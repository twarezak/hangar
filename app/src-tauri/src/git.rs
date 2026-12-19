//! Read-only git state of the repository that holds the data folder. Hangar
//! never commits, pulls or pushes on its own.

use std::path::Path;
use std::process::Command;

use serde::Serialize;

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitStatus {
    pub repo: bool,
    pub branch: Option<String>,
    /// Files with uncommitted changes.
    pub changed: u32,
    /// Commits not pushed yet / not pulled yet, as of the last fetch.
    pub ahead: u32,
    pub behind: u32,
}

pub fn status(dir: &Path) -> GitStatus {
    let out = Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(["status", "--porcelain=v2", "--branch"])
        // Do not even refresh the index: reading must not write.
        .env("GIT_OPTIONAL_LOCKS", "0")
        .output();
    let Ok(out) = out else {
        return GitStatus::default();
    };
    if !out.status.success() {
        return GitStatus::default();
    }
    parse(&String::from_utf8_lossy(&out.stdout))
}

fn parse(text: &str) -> GitStatus {
    let mut s = GitStatus {
        repo: true,
        ..GitStatus::default()
    };
    for line in text.lines() {
        if let Some(head) = line.strip_prefix("# branch.head ") {
            s.branch = Some(head.to_string());
        } else if let Some(ab) = line.strip_prefix("# branch.ab ") {
            for part in ab.split_whitespace() {
                if let Some(n) = part.strip_prefix('+') {
                    s.ahead = n.parse().unwrap_or(0);
                } else if let Some(n) = part.strip_prefix('-') {
                    s.behind = n.parse().unwrap_or(0);
                }
            }
        } else if !line.starts_with('#') && !line.is_empty() {
            s.changed += 1;
        }
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_porcelain_v2() {
        let s = parse("# branch.oid abc\n# branch.head main\n# branch.upstream origin/main\n# branch.ab +2 -1\n1 .M N... 100644 100644 100644 a b data/entries/x.json\n? data/entries/y.json\n");
        assert!(s.repo);
        assert_eq!(s.branch.as_deref(), Some("main"));
        assert_eq!((s.ahead, s.behind, s.changed), (2, 1, 2));
    }
}
