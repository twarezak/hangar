//! The few Search Console calls Hangar needs.

use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::{Error, Result};

const API: &str = "https://www.googleapis.com/webmasters/v3/sites";
const INSPECT: &str = "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";
const SCOPE: &str = "https://www.googleapis.com/auth/webmasters.readonly";
/// The most rows the API returns at once.
const ROWS: usize = 25_000;
const TRIES: u32 = 6;

#[derive(Debug, Clone, Deserialize)]
pub struct Row {
    pub keys: Vec<String>,
    pub clicks: f64,
    pub impressions: f64,
    pub position: f64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Inspection {
    pub state: String,
    pub last_crawl: Option<String>,
}

/// Where the data comes from. Tests use a made-up one.
pub trait Source: Sync {
    fn properties(&self) -> Result<Vec<String>>;
    /// Every row for the days, only days whose data is final.
    fn rows(
        &self,
        property: &str,
        kind: &str,
        first: &str,
        last: &str,
        dimensions: &[&str],
    ) -> Result<Vec<Row>>;
    fn inspect(&self, property: &str, url: &str) -> Result<Inspection>;
}

#[derive(Deserialize)]
struct Key {
    client_email: String,
    private_key: String,
    token_uri: String,
}

#[derive(Serialize)]
struct Claims<'a> {
    iss: &'a str,
    scope: &'a str,
    aud: &'a str,
    iat: i64,
    exp: i64,
}

pub struct Google {
    key: Key,
    agent: ureq::Agent,
    token: Mutex<Option<(String, Instant)>>,
}

impl Google {
    pub fn new(key: &Path) -> Result<Google> {
        let bad = |e: String| Error(format!("Google key {}: {e}", key.display()));
        let text = std::fs::read_to_string(key).map_err(|e| bad(e.to_string()))?;
        // The parser's message could quote the file, so it is not repeated.
        let key =
            serde_json::from_str(&text).map_err(|_| bad("not a service account key".into()))?;
        let agent = ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(90)))
            .http_status_as_error(false)
            .build()
            .into();
        Ok(Google {
            key,
            agent,
            token: Mutex::new(None),
        })
    }

    /// The address to add as a user in Search Console.
    pub fn email(&self) -> &str {
        &self.key.client_email
    }

    fn token(&self) -> Result<String> {
        let mut held = self.token.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((token, until)) = held.as_ref() {
            if Instant::now() < *until {
                return Ok(token.clone());
            }
        }
        let failed = |e: String| Error(format!("cannot sign in to Google: {e}"));
        let now = chrono::Utc::now().timestamp();
        let claims = Claims {
            iss: &self.key.client_email,
            scope: SCOPE,
            aud: &self.key.token_uri,
            iat: now,
            exp: now + 3600,
        };
        let signer = jsonwebtoken::EncodingKey::from_rsa_pem(self.key.private_key.as_bytes())
            .map_err(|e| failed(e.to_string()))?;
        let header = jsonwebtoken::Header::new(jsonwebtoken::Algorithm::RS256);
        let jwt =
            jsonwebtoken::encode(&header, &claims, &signer).map_err(|e| failed(e.to_string()))?;
        let mut answer = self
            .agent
            .post(&self.key.token_uri)
            .send_form([
                ("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer"),
                ("assertion", &jwt),
            ])
            .map_err(|e| failed(e.to_string()))?;
        let status = answer.status();
        let body: Value = answer
            .body_mut()
            .read_json()
            .map_err(|e| failed(e.to_string()))?;
        let token = body["access_token"]
            .as_str()
            .ok_or_else(|| failed(format!("HTTP {status}, {}", body["error_description"])))?
            .to_string();
        *held = Some((token.clone(), Instant::now() + Duration::from_secs(3000)));
        Ok(token)
    }

    /// Repeats a call that failed for a passing reason: network, quota, server.
    fn call(&self, url: &str, body: Option<&Value>) -> Result<Value> {
        let mut last = String::new();
        for attempt in 0..TRIES {
            if attempt > 0 {
                std::thread::sleep(Duration::from_secs(1 << attempt));
            }
            let auth = format!("Bearer {}", self.token()?);
            let sent = match body {
                Some(b) => self
                    .agent
                    .post(url)
                    .header("Authorization", &auth)
                    .send_json(b),
                None => self.agent.get(url).header("Authorization", &auth).call(),
            };
            let mut answer = match sent {
                Ok(a) => a,
                Err(e) => {
                    last = e.to_string();
                    continue;
                }
            };
            let status = answer.status().as_u16();
            let text = match answer
                .body_mut()
                .with_config()
                .limit(200 << 20)
                .read_to_string()
            {
                Ok(t) => t,
                Err(e) => {
                    last = e.to_string();
                    continue;
                }
            };
            if status == 200 {
                return serde_json::from_str(&text)
                    .map_err(|e| Error(format!("Search Console: {e}")));
            }
            let message = serde_json::from_str::<Value>(&text)
                .ok()
                .and_then(|v| Some(v["error"]["message"].as_str()?.to_string()))
                .unwrap_or_default();
            last = format!("HTTP {status} {message}");
            let quota = status == 403 && text.to_lowercase().contains("quota");
            if !quota && !matches!(status, 429 | 500 | 502 | 503 | 504) {
                break;
            }
        }
        Err(Error(format!("Search Console: {last}")))
    }
}

impl Source for Google {
    fn properties(&self) -> Result<Vec<String>> {
        let answer = self.call(API, None)?;
        Ok(answer["siteEntry"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|s| s["permissionLevel"] != "siteUnverifiedUser")
            .filter_map(|s| Some(s["siteUrl"].as_str()?.to_string()))
            .collect())
    }

    fn rows(
        &self,
        property: &str,
        kind: &str,
        first: &str,
        last: &str,
        dimensions: &[&str],
    ) -> Result<Vec<Row>> {
        let url = format!(
            "{API}/{}/searchAnalytics/query",
            utf8_percent_encode(property, NON_ALPHANUMERIC)
        );
        let mut all = Vec::new();
        loop {
            let mut answer = self.call(
                &url,
                Some(&json!({
                    "startDate": first, "endDate": last, "dimensions": dimensions, "type": kind,
                    "dataState": "final", "rowLimit": ROWS, "startRow": all.len(),
                })),
            )?;
            let rows: Vec<Row> = match answer.get_mut("rows") {
                Some(rows) => serde_json::from_value(rows.take())
                    .map_err(|e| Error(format!("Search Console: {e}")))?,
                None => Vec::new(),
            };
            let n = rows.len();
            all.extend(rows);
            if n < ROWS {
                return Ok(all);
            }
        }
    }

    fn inspect(&self, property: &str, url: &str) -> Result<Inspection> {
        let answer = self.call(
            INSPECT,
            Some(&json!({"inspectionUrl": url, "siteUrl": property})),
        )?;
        let status = &answer["inspectionResult"]["indexStatusResult"];
        Ok(Inspection {
            state: status["coverageState"]
                .as_str()
                .unwrap_or("Unknown")
                .to_string(),
            last_crawl: status["lastCrawlTime"]
                .as_str()
                .map(|t| t.chars().take(10).collect()),
        })
    }
}
