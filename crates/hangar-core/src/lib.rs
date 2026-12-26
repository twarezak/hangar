//! Hangar core: the data model, validation, ISO weeks, the attention map and
//! "What's next". No OS-specific code lives here; the CLI and the app share it.

pub mod attention;
pub mod entry;
pub mod ideas;
pub mod model;
pub mod next;
pub mod schema;
pub mod seo;
pub mod settings;
pub mod site;
pub mod snapshot;
pub mod store;
pub mod week;
pub mod write;

pub use store::{load, Workspace};

#[cfg(test)]
pub(crate) mod test_support {
    use std::path::Path;

    use crate::store::{load, Workspace};

    /// The invented example data in `fixtures/data`.
    pub fn fixture_ws() -> Workspace {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures")
            .join("data");
        let ws = load(&dir).expect("fixtures load");
        assert!(
            ws.problems.is_empty(),
            "fixture problems: {:?}",
            ws.problems
        );
        ws
    }
}
