//! JSON Schema validation. The schemas live in `schemas/` at the repository
//! root and are compiled into the binary, so the app, the CLI and agents all
//! check against the same files.

use std::sync::OnceLock;

use jsonschema::Validator;
use serde_json::Value;

use crate::store::Collection;

const SITE: &str = include_str!("../../../schemas/site.schema.json");
const ENTRY: &str = include_str!("../../../schemas/entry.schema.json");
const HISTORY: &str = include_str!("../../../schemas/history.schema.json");
const SEO: &str = include_str!("../../../schemas/seo.schema.json");
const IDEAS: &str = include_str!("../../../schemas/ideas.schema.json");
const SETTINGS: &str = include_str!("../../../schemas/settings.schema.json");

fn compile(source: &str) -> Validator {
    let schema: Value = serde_json::from_str(source).expect("bundled schema is valid JSON");
    jsonschema::validator_for(&schema).expect("bundled schema compiles")
}

fn validator(collection: Collection) -> &'static Validator {
    static SITE_V: OnceLock<Validator> = OnceLock::new();
    static ENTRY_V: OnceLock<Validator> = OnceLock::new();
    static HISTORY_V: OnceLock<Validator> = OnceLock::new();
    static SEO_V: OnceLock<Validator> = OnceLock::new();
    static IDEAS_V: OnceLock<Validator> = OnceLock::new();
    match collection {
        Collection::Sites => SITE_V.get_or_init(|| compile(SITE)),
        Collection::Entries => ENTRY_V.get_or_init(|| compile(ENTRY)),
        Collection::History => HISTORY_V.get_or_init(|| compile(HISTORY)),
        Collection::Seo => SEO_V.get_or_init(|| compile(SEO)),
        Collection::Ideas => IDEAS_V.get_or_init(|| compile(IDEAS)),
    }
}

/// Human-readable schema violations for one document, empty when valid.
pub fn validate(collection: Collection, doc: &Value) -> Vec<String> {
    violations(validator(collection), doc)
}

/// The same for `settings.json`.
pub fn validate_settings(doc: &Value) -> Vec<String> {
    static SETTINGS_V: OnceLock<Validator> = OnceLock::new();
    violations(SETTINGS_V.get_or_init(|| compile(SETTINGS)), doc)
}

fn violations(validator: &Validator, doc: &Value) -> Vec<String> {
    validator
        .iter_errors(doc)
        .map(|e| {
            let path = e.instance_path().to_string();
            let msg = e.masked().to_string();
            if path.is_empty() {
                msg
            } else {
                format!("{path}: {msg}")
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn accepts_minimal_site_and_unknown_fields() {
        let doc = json!({"name": "example.com", "cadence": 4, "tier": "core", "owner": "me"});
        assert!(validate(Collection::Sites, &doc).is_empty());
    }

    #[test]
    fn reports_path_and_problem() {
        let doc = json!({"site": "example.com", "date": "19.12.2026", "new": -1});
        let errors = validate(Collection::Entries, &doc);
        assert_eq!(errors.len(), 2, "{errors:?}");
        assert!(errors.iter().any(|e| e.starts_with("/date")));
        assert!(errors.iter().any(|e| e.starts_with("/new")));
    }

    #[test]
    fn seo_dates_may_be_null() {
        let doc = json!({"site": "example.com", "lastAudit": null, "nextAudit": "2027-01-10", "checks": []});
        assert!(validate(Collection::Seo, &doc).is_empty());
    }
}
