//! The back and forward buttons of a mouse. macOS does not promise to hand
//! them to the web view, so they are read from the app's own events there.
//! On other systems the web view gets them as ordinary mouse buttons.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Step {
    Back,
    Forward,
}

/// Calls `on_step` for each press while the app is in front. Call it once, on
/// the main thread.
#[cfg(target_os = "macos")]
pub fn listen<F>(on_step: F)
where
    F: Fn(Step) + 'static,
{
    use std::ptr::{null_mut, NonNull};

    use block2::RcBlock;
    use objc2_app_kit::{NSEvent, NSEventMask, NSEventType};

    let handler = RcBlock::new(move |event: NonNull<NSEvent>| -> *mut NSEvent {
        // SAFETY: AppKit passes a valid event for the length of this call.
        let e = unsafe { event.as_ref() };
        let kind = e.r#type();
        let step = if kind == NSEventType::Swipe {
            // Mouse software often sends the buttons as a sideways swipe.
            swiped(e.deltaX())
        } else {
            pressed(e.buttonNumber())
        };
        let Some(step) = step else {
            return event.as_ptr();
        };
        if kind != NSEventType::OtherMouseUp {
            on_step(step);
        }
        // Handled here, so the web view does not act on it a second time.
        null_mut()
    });
    let mask = NSEventMask::OtherMouseDown | NSEventMask::OtherMouseUp | NSEventMask::Swipe;
    // SAFETY: the handler returns the event it was given, or null.
    let monitor = unsafe { NSEvent::addLocalMonitorForEventsMatchingMask_handler(mask, &handler) };
    // It listens for as long as the app runs.
    std::mem::forget(monitor);
}

#[cfg(not(target_os = "macos"))]
pub fn listen<F>(_on_step: F)
where
    F: Fn(Step) + 'static,
{
}

/// Buttons are counted from 0: left, right, middle, back, forward.
#[cfg(any(target_os = "macos", test))]
fn pressed(button: isize) -> Option<Step> {
    match button {
        3 => Some(Step::Back),
        4 => Some(Step::Forward),
        _ => None,
    }
}

#[cfg(any(target_os = "macos", test))]
fn swiped(delta_x: f64) -> Option<Step> {
    if delta_x > 0.0 {
        Some(Step::Back)
    } else if delta_x < 0.0 {
        Some(Step::Forward)
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_side_buttons_step() {
        assert_eq!(pressed(2), None);
        assert_eq!(pressed(3), Some(Step::Back));
        assert_eq!(pressed(4), Some(Step::Forward));
        assert_eq!(pressed(5), None);
    }

    #[test]
    fn a_vertical_swipe_is_not_a_step() {
        assert_eq!(swiped(1.0), Some(Step::Back));
        assert_eq!(swiped(-1.0), Some(Step::Forward));
        assert_eq!(swiped(0.0), None);
    }
}
