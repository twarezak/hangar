//! OS-dependent pieces behind a small interface: where settings live and how
//! the data folder is watched, and the side buttons of a mouse. Everything else is in `hangar-core`.

pub mod mouse;
pub mod settings;
pub mod watch;
