//! The daily download as a job of the operating system, so it also runs while the
//! app is closed. Only macOS (launchd) for now; elsewhere `supported` is false and
//! the user adds the command to cron or a systemd timer.

use serde::Serialize;

use crate::{Error, Result};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Schedule {
    pub supported: bool,
    /// "10:15", or `None` when there is no daily download.
    pub time: Option<String>,
}

/// "9:05" as hour and minute.
pub fn parse_time(text: &str) -> Result<(u32, u32)> {
    text.split_once(':')
        .and_then(|(h, m)| Some((h.parse().ok()?, m.parse().ok()?)))
        .filter(|(h, m)| *h < 24 && *m < 60)
        .ok_or_else(|| Error(format!("\"{text}\" is not a time, use HH:MM")))
}

#[cfg(not(target_os = "macos"))]
mod system {
    use super::*;

    pub fn read() -> Result<Schedule> {
        Ok(Schedule {
            supported: false,
            time: None,
        })
    }
    pub fn set(_: Option<(u32, u32)>, _: &[String]) -> Result<()> {
        Err(Error(
            "a daily download can only be set up on macOS; use cron or a systemd timer".into(),
        ))
    }
}

#[cfg(target_os = "macos")]
mod system {
    use std::path::PathBuf;
    use std::process::Command;

    use super::*;

    const LABEL: &str = "dev.hangar.search-console";

    fn home() -> Result<PathBuf> {
        dirs::home_dir().ok_or_else(|| Error("no home folder".into()))
    }

    fn file() -> Result<PathBuf> {
        Ok(home()?
            .join("Library")
            .join("LaunchAgents")
            .join(format!("{LABEL}.plist")))
    }

    pub fn read() -> Result<Schedule> {
        let time = match std::fs::read_to_string(file()?) {
            Ok(text) => time_in(&text),
            Err(_) => None,
        };
        Ok(Schedule {
            supported: true,
            time,
        })
    }

    pub(super) fn time_in(plist: &str) -> Option<String> {
        let number = |key: &str| -> Option<u32> {
            let rest = plist.split_once(&format!("<key>{key}</key>"))?.1;
            rest.split_once("<integer>")?
                .1
                .split_once("</integer>")?
                .0
                .trim()
                .parse()
                .ok()
        };
        Some(format!("{:02}:{:02}", number("Hour")?, number("Minute")?))
    }

    fn escape(text: &str) -> String {
        text.replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;")
    }

    pub(super) fn plist((hour, minute): (u32, u32), command: &[String], log: &str) -> String {
        let command: String = command
            .iter()
            .map(|a| format!("    <string>{}</string>\n", escape(a)))
            .collect();
        let log = escape(log);
        format!(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>{LABEL}</string>
  <key>ProgramArguments</key>
  <array>
{command}  </array>
  <key>StartCalendarInterval</key>
  <dict>
    <key>Hour</key><integer>{hour}</integer>
    <key>Minute</key><integer>{minute}</integer>
  </dict>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>{log}</string>
  <key>StandardErrorPath</key><string>{log}</string>
</dict>
</plist>
"#
        )
    }

    fn launchctl(arguments: &[&str]) -> Result<()> {
        let out = Command::new("/bin/launchctl")
            .args(arguments)
            .output()
            .map_err(|e| Error(format!("launchctl: {e}")))?;
        if out.status.success() {
            return Ok(());
        }
        Err(Error(format!(
            "launchctl: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        )))
    }

    pub fn set(time: Option<(u32, u32)>, command: &[String]) -> Result<()> {
        let file = file()?;
        let out = Command::new("/usr/bin/id")
            .arg("-u")
            .output()
            .map_err(|e| Error(format!("id: {e}")))?;
        let domain = format!("gui/{}", String::from_utf8_lossy(&out.stdout).trim());
        // An error only says that the job was not loaded.
        let _ = launchctl(&["bootout", &format!("{domain}/{LABEL}")]);
        let failed = |e: std::io::Error| Error(format!("{}: {e}", file.display()));
        let Some(time) = time else {
            return match std::fs::remove_file(&file) {
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(failed(e)),
                _ => Ok(()),
            };
        };
        let logs = home()?.join("Library").join("Logs").join("Hangar");
        std::fs::create_dir_all(&logs).map_err(|e| Error(format!("{}: {e}", logs.display())))?;
        if let Some(dir) = file.parent() {
            std::fs::create_dir_all(dir).map_err(failed)?;
        }
        let log = logs.join("search-console.log");
        std::fs::write(&file, plist(time, command, &log.to_string_lossy())).map_err(failed)?;
        launchctl(&["bootstrap", &domain, &file.to_string_lossy()])
    }
}

pub fn read() -> Result<Schedule> {
    system::read()
}

/// Runs `command` every day at `time`, or never with `None`.
pub fn set(time: Option<&str>, command: &[String]) -> Result<()> {
    system::set(time.map(parse_time).transpose()?, command)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_times() {
        assert_eq!(parse_time("9:05").unwrap(), (9, 5));
        for bad in ["", "9", "24:00", "10:60", "a:b"] {
            assert!(parse_time(bad).is_err(), "{bad}");
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn writes_a_job_it_can_read_back() {
        let text = system::plist(
            (7, 5),
            &["/A & B/hangar".into(), "gsc".into()],
            "/tmp/x.log",
        );
        assert!(text.contains("<string>/A &amp; B/hangar</string>\n    <string>gsc</string>"));
        assert_eq!(system::time_in(&text).as_deref(), Some("07:05"));
    }
}
