//! OS-dependent pieces behind a small interface: where settings live and how
//! the data folder is watched and how windows look. Everything else is in `hangar-core`.

pub mod settings;
pub mod watch;
pub mod window;
