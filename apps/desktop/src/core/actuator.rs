use std::sync::Arc;
use std::time::Duration;

use super::PasteStatus;
use super::action::{ActionError, ActionFailure};
use super::input::{self, MouseButton, ScrollDelta, ScrollMotion, ScrollPhase, ZoomPhase};
use super::keys::{self, KeyChord, KeyId, Modifiers};
use super::paste::{self, PasteSuffix};
use super::system;

pub(crate) trait SystemProbe: Send + Sync {
    fn paste_status(&self) -> PasteStatus;
    fn frontmost_is_self_or_absent(&self) -> bool;
}

pub(crate) trait PasteTransport: Send + Sync {
    fn paste_text(&self, text: &str) -> Result<(), ActionFailure>;
}

pub(crate) trait KeyOutput: Send + Sync {
    fn send_key(&self, chord: &KeyChord) -> Result<(), ActionFailure>;
}

pub(crate) trait PointerOutput: Send + Sync {
    fn move_mouse(&self, dx: f64, dy: f64) -> Result<(), ActionFailure>;
    fn scroll(&self, steps: i32) -> Result<(), ActionFailure>;
    fn scroll_pixels(
        &self,
        pixels: ScrollDelta,
        phase: Option<ScrollPhase>,
    ) -> Result<(), ActionFailure>;
    fn scroll_motion(
        &self,
        delta: ScrollMotion,
        phase: Option<ScrollPhase>,
    ) -> Result<bool, ActionFailure>;
    fn zoom(&self, delta: i32, phase: ZoomPhase) -> Result<(), ActionFailure>;
    fn click(&self, button: MouseButton) -> Result<(), ActionFailure>;
    fn left_button(&self, pressed: bool) -> Result<(), ActionFailure>;
}

pub(crate) trait DesktopActions: Send + Sync + 'static {
    fn preflight(&self) -> Result<(), ActionFailure>;
    fn preflight_window(&self) -> Result<(), ActionFailure>;
    fn paste(&self, text: &str, suffix: PasteSuffix) -> Result<(), ActionFailure>;
    fn send_key(&self, chord: &KeyChord) -> Result<(), ActionFailure>;
    fn move_mouse(&self, dx: f64, dy: f64) -> Result<(), ActionFailure>;
    fn scroll(&self, steps: i32) -> Result<(), ActionFailure>;
    fn scroll_motion(
        &self,
        delta: ScrollMotion,
        phase: Option<ScrollPhase>,
    ) -> Result<bool, ActionFailure>;
    fn zoom(&self, delta: i32, phase: ZoomPhase) -> Result<(), ActionFailure>;
    fn zoom_end(&self) -> Result<(), ActionFailure>;
    fn click(&self, button: MouseButton) -> Result<(), ActionFailure>;
    fn drag_begin(&self) -> Result<(), ActionFailure>;
    fn drag_end(&self) -> Result<(), ActionFailure>;
    fn scroll_end(&self, phase: ScrollPhase) -> Result<(), ActionFailure>;
}

pub(crate) struct SystemActions {
    probe: Arc<dyn SystemProbe>,
    paste: Arc<dyn PasteTransport>,
    keys: Arc<dyn KeyOutput>,
    pointer: Arc<dyn PointerOutput>,
    suffix_delay: Duration,
}

impl SystemActions {
    pub(crate) fn system() -> Self {
        Self::with_parts(
            Arc::new(SystemProbeImpl),
            Arc::new(SystemPasteTransport),
            Arc::new(SystemKeyOutput),
            Arc::new(SystemPointerOutput),
            Duration::from_millis(40),
        )
    }

    fn with_parts(
        probe: Arc<dyn SystemProbe>,
        paste: Arc<dyn PasteTransport>,
        keys: Arc<dyn KeyOutput>,
        pointer: Arc<dyn PointerOutput>,
        suffix_delay: Duration,
    ) -> Self {
        Self {
            probe,
            paste,
            keys,
            pointer,
            suffix_delay,
        }
    }

    fn preflight(&self) -> Result<(), ActionFailure> {
        let status = self.probe.paste_status();
        if !status.accessibility_granted {
            return Err(ActionFailure::new(ActionError::AccessibilityMissing));
        }
        if status.secure_input {
            return Err(ActionFailure::new(ActionError::SecureInput));
        }
        if self.probe.frontmost_is_self_or_absent() {
            return Err(ActionFailure::new(ActionError::TargetNotFocused));
        }
        Ok(())
    }

    fn suffix_chord(suffix: PasteSuffix) -> Option<KeyChord> {
        match suffix {
            PasteSuffix::None => None,
            PasteSuffix::Enter => Some(KeyChord {
                key: KeyId::Enter,
                modifiers: Modifiers::default(),
            }),
            PasteSuffix::AltEnter => Some(KeyChord {
                key: KeyId::Enter,
                modifiers: Modifiers {
                    alt: true,
                    ..Modifiers::default()
                },
            }),
        }
    }
}

impl DesktopActions for SystemActions {
    fn preflight(&self) -> Result<(), ActionFailure> {
        Self::preflight(self)
    }

    fn preflight_window(&self) -> Result<(), ActionFailure> {
        let status = self.probe.paste_status();
        if !status.accessibility_granted {
            return Err(ActionFailure::new(ActionError::AccessibilityMissing));
        }
        if status.secure_input {
            return Err(ActionFailure::new(ActionError::SecureInput));
        }
        Ok(())
    }

    fn paste(&self, text: &str, suffix: PasteSuffix) -> Result<(), ActionFailure> {
        self.preflight()?;
        self.paste.paste_text(text)?;
        if let Some(chord) = Self::suffix_chord(suffix) {
            std::thread::sleep(self.suffix_delay);
            if let Err(failure) = self.keys.send_key(&chord) {
                tracing::warn!(
                    "failed to simulate post-paste suffix key: {}",
                    failure.code()
                );
                return Err(ActionFailure::new(ActionError::EnterFailed));
            }
        }
        Ok(())
    }

    fn send_key(&self, chord: &KeyChord) -> Result<(), ActionFailure> {
        self.preflight()?;
        self.keys.send_key(chord)
    }

    fn move_mouse(&self, dx: f64, dy: f64) -> Result<(), ActionFailure> {
        self.preflight()?;
        self.pointer.move_mouse(dx, dy)
    }

    fn scroll(&self, steps: i32) -> Result<(), ActionFailure> {
        self.preflight()?;
        self.pointer.scroll(steps)
    }

    fn scroll_motion(
        &self,
        delta: ScrollMotion,
        phase: Option<ScrollPhase>,
    ) -> Result<bool, ActionFailure> {
        self.preflight()?;
        self.pointer.scroll_motion(delta, phase)
    }

    fn zoom(&self, delta: i32, phase: ZoomPhase) -> Result<(), ActionFailure> {
        self.preflight()?;
        self.pointer.zoom(delta, phase)
    }

    fn zoom_end(&self) -> Result<(), ActionFailure> {
        self.pointer.zoom(0, ZoomPhase::End)
    }

    fn click(&self, button: MouseButton) -> Result<(), ActionFailure> {
        self.preflight()?;
        self.pointer.click(button)
    }

    fn drag_begin(&self) -> Result<(), ActionFailure> {
        self.preflight()?;
        self.pointer.left_button(true)
    }

    fn drag_end(&self) -> Result<(), ActionFailure> {
        self.pointer.left_button(false)
    }

    fn scroll_end(&self, phase: ScrollPhase) -> Result<(), ActionFailure> {
        self.pointer
            .scroll_pixels(ScrollDelta::default(), Some(phase))
    }
}

struct SystemProbeImpl;

impl SystemProbe for SystemProbeImpl {
    fn paste_status(&self) -> PasteStatus {
        system::platform_paste_status()
    }

    fn frontmost_is_self_or_absent(&self) -> bool {
        system::frontmost_is_self_or_absent()
    }
}

struct SystemPasteTransport;

impl PasteTransport for SystemPasteTransport {
    fn paste_text(&self, text: &str) -> Result<(), ActionFailure> {
        paste::paste_text(text)
    }
}

struct SystemKeyOutput;

impl KeyOutput for SystemKeyOutput {
    fn send_key(&self, chord: &KeyChord) -> Result<(), ActionFailure> {
        keys::simulate_key_chord(chord)
    }
}

struct SystemPointerOutput;

impl PointerOutput for SystemPointerOutput {
    fn move_mouse(&self, dx: f64, dy: f64) -> Result<(), ActionFailure> {
        input::simulate_mouse_move(dx, dy)
    }

    fn scroll(&self, steps: i32) -> Result<(), ActionFailure> {
        input::simulate_mouse_scroll(steps)
    }

    fn scroll_pixels(
        &self,
        pixels: ScrollDelta,
        phase: Option<ScrollPhase>,
    ) -> Result<(), ActionFailure> {
        input::simulate_mouse_scroll_pixels(pixels, phase)
    }

    fn scroll_motion(
        &self,
        delta: ScrollMotion,
        phase: Option<ScrollPhase>,
    ) -> Result<bool, ActionFailure> {
        input::simulate_mouse_scroll_motion(delta, phase)
    }

    fn zoom(&self, delta: i32, phase: ZoomPhase) -> Result<(), ActionFailure> {
        input::simulate_zoom(delta, phase)
    }

    fn click(&self, button: MouseButton) -> Result<(), ActionFailure> {
        input::simulate_mouse_click(button)
    }

    fn left_button(&self, pressed: bool) -> Result<(), ActionFailure> {
        input::simulate_left_button(pressed)
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use super::*;

    #[derive(Default)]
    struct FakeProbe {
        status: Mutex<PasteStatus>,
        frontmost: Mutex<bool>,
    }

    impl FakeProbe {
        fn failing(code: ActionError) -> Self {
            let probe = Self::default();
            match code {
                ActionError::AccessibilityMissing => {
                    *probe.status.lock().unwrap() = PasteStatus::default();
                }
                ActionError::SecureInput => {
                    *probe.status.lock().unwrap() = PasteStatus {
                        accessibility_granted: true,
                        secure_input: true,
                    };
                }
                ActionError::TargetNotFocused => {
                    *probe.status.lock().unwrap() = PasteStatus {
                        accessibility_granted: true,
                        secure_input: false,
                    };
                    *probe.frontmost.lock().unwrap() = true;
                }
                _ => unreachable!(),
            }
            probe
        }
    }

    impl SystemProbe for FakeProbe {
        fn paste_status(&self) -> PasteStatus {
            *self.status.lock().unwrap()
        }

        fn frontmost_is_self_or_absent(&self) -> bool {
            *self.frontmost.lock().unwrap()
        }
    }

    struct PassingProbe;

    impl SystemProbe for PassingProbe {
        fn paste_status(&self) -> PasteStatus {
            PasteStatus {
                accessibility_granted: true,
                secure_input: false,
            }
        }

        fn frontmost_is_self_or_absent(&self) -> bool {
            false
        }
    }

    #[derive(Default)]
    struct Recorder {
        events: Mutex<Vec<String>>,
        paste_failure: Mutex<Option<ActionError>>,
        key_failure: Mutex<Option<ActionError>>,
        pointer_failure: Mutex<Option<ActionError>>,
    }

    impl Recorder {
        fn push(&self, event: impl Into<String>) {
            self.events.lock().unwrap().push(event.into());
        }

        fn take(&self) -> Vec<String> {
            self.events.lock().unwrap().clone()
        }

        fn fail_next(&self, slot: &Mutex<Option<ActionError>>, error: ActionError) {
            *slot.lock().unwrap() = Some(error);
        }
    }

    impl PasteTransport for Recorder {
        fn paste_text(&self, text: &str) -> Result<(), ActionFailure> {
            self.push(format!("paste:{text}"));
            match self.paste_failure.lock().unwrap().take() {
                Some(error) => Err(ActionFailure::new(error)),
                None => Ok(()),
            }
        }
    }

    impl KeyOutput for Recorder {
        fn send_key(&self, _chord: &KeyChord) -> Result<(), ActionFailure> {
            self.push("key");
            match self.key_failure.lock().unwrap().take() {
                Some(error) => Err(ActionFailure::new(error)),
                None => Ok(()),
            }
        }
    }

    impl PointerOutput for Recorder {
        fn move_mouse(&self, dx: f64, dy: f64) -> Result<(), ActionFailure> {
            self.push(format!("move:{dx},{dy}"));
            self.take_pointer_failure()
        }

        fn scroll(&self, steps: i32) -> Result<(), ActionFailure> {
            self.push(format!("scroll:{steps}"));
            self.take_pointer_failure()
        }

        fn scroll_pixels(
            &self,
            pixels: ScrollDelta,
            phase: Option<ScrollPhase>,
        ) -> Result<(), ActionFailure> {
            self.push(format!("scroll_pixels:{},{}:{phase:?}", pixels.x, pixels.y));
            self.take_pointer_failure()
        }

        fn scroll_motion(
            &self,
            delta: ScrollMotion,
            phase: Option<ScrollPhase>,
        ) -> Result<bool, ActionFailure> {
            self.push(format!(
                "scroll_motion:{:.3},{:.3}:{phase:?}",
                delta.x, delta.y
            ));
            self.take_pointer_failure()?;
            Ok(true)
        }

        fn zoom(&self, delta: i32, phase: ZoomPhase) -> Result<(), ActionFailure> {
            self.push(format!("zoom:{delta}:{phase:?}"));
            self.take_pointer_failure()
        }

        fn click(&self, button: MouseButton) -> Result<(), ActionFailure> {
            self.push(format!("click:{button:?}"));
            self.take_pointer_failure()
        }

        fn left_button(&self, pressed: bool) -> Result<(), ActionFailure> {
            self.push(format!("left_button:{pressed}"));
            self.take_pointer_failure()
        }
    }

    impl Recorder {
        fn take_pointer_failure(&self) -> Result<(), ActionFailure> {
            match self.pointer_failure.lock().unwrap().take() {
                Some(error) => Err(ActionFailure::new(error)),
                None => Ok(()),
            }
        }
    }

    fn actions_with(probe: Arc<dyn SystemProbe>, recorder: &Arc<Recorder>) -> SystemActions {
        SystemActions::with_parts(
            probe,
            recorder.clone(),
            recorder.clone(),
            recorder.clone(),
            Duration::ZERO,
        )
    }

    #[test]
    fn preflight_blocks_every_user_action_in_priority_order() {
        for (error, probe) in [
            (
                ActionError::AccessibilityMissing,
                FakeProbe::failing(ActionError::AccessibilityMissing),
            ),
            (
                ActionError::SecureInput,
                FakeProbe::failing(ActionError::SecureInput),
            ),
            (
                ActionError::TargetNotFocused,
                FakeProbe::failing(ActionError::TargetNotFocused),
            ),
        ] {
            let recorder = Arc::new(Recorder::default());
            let actions = actions_with(Arc::new(probe), &recorder);

            assert_eq!(
                actions.paste("hi", PasteSuffix::Enter).unwrap_err().error,
                error
            );
            assert_eq!(
                actions.send_key(&keys::copy_chord()).unwrap_err().error,
                error
            );
            assert_eq!(actions.move_mouse(1.0, 2.0).unwrap_err().error, error);
            assert_eq!(actions.scroll(1).unwrap_err().error, error);
            assert_eq!(
                actions
                    .scroll_motion(ScrollMotion { x: 0.0, y: 3.5 }, None)
                    .unwrap_err()
                    .error,
                error
            );
            assert_eq!(
                actions.zoom(100, ZoomPhase::Begin).unwrap_err().error,
                error
            );
            assert_eq!(actions.click(MouseButton::Left).unwrap_err().error, error);
            assert_eq!(actions.drag_begin().unwrap_err().error, error);
            assert!(
                recorder.take().is_empty(),
                "no primitive may run before preflight"
            );
        }
    }

    #[test]
    fn paste_runs_transport_then_suffix_and_never_suffix_after_failed_paste() {
        let recorder = Arc::new(Recorder::default());
        let actions = actions_with(Arc::new(PassingProbe), &recorder);

        actions.paste("hello", PasteSuffix::Enter).unwrap();
        assert_eq!(recorder.take(), vec!["paste:hello", "key"]);

        let recorder = Arc::new(Recorder::default());
        recorder.fail_next(&recorder.paste_failure, ActionError::ClipboardWrite);
        let actions = actions_with(Arc::new(PassingProbe), &recorder);
        let failure = actions.paste("lost", PasteSuffix::AltEnter).unwrap_err();
        assert_eq!(failure.error, ActionError::ClipboardWrite);
        assert_eq!(recorder.take(), vec!["paste:lost"]);

        let recorder = Arc::new(Recorder::default());
        let actions = actions_with(Arc::new(PassingProbe), &recorder);
        actions.paste("no suffix", PasteSuffix::None).unwrap();
        assert_eq!(recorder.take(), vec!["paste:no suffix"]);
    }

    #[test]
    fn suffix_failure_is_enter_failed_after_transport_succeeded() {
        let recorder = Arc::new(Recorder::default());
        recorder.fail_next(&recorder.key_failure, ActionError::KeyFailed);
        let actions = actions_with(Arc::new(PassingProbe), &recorder);

        let failure = actions.paste("delivered", PasteSuffix::Enter).unwrap_err();
        assert_eq!(failure.error, ActionError::EnterFailed);
        assert_eq!(recorder.take(), vec!["paste:delivered", "key"]);
    }

    #[test]
    fn cleanup_actions_bypass_preflight_and_are_explicit() {
        for probe_error in [
            ActionError::AccessibilityMissing,
            ActionError::SecureInput,
            ActionError::TargetNotFocused,
        ] {
            let recorder = Arc::new(Recorder::default());
            let actions = actions_with(Arc::new(FakeProbe::failing(probe_error)), &recorder);

            actions.drag_end().unwrap();
            actions.scroll_end(ScrollPhase::MomentumEnd).unwrap();
            actions.zoom_end().unwrap();
            assert_eq!(
                recorder.take(),
                vec![
                    "left_button:false".to_string(),
                    format!("scroll_pixels:0,0:{:?}", Some(ScrollPhase::MomentumEnd)),
                    format!("zoom:0:{:?}", ZoomPhase::End),
                ]
            );
        }
    }

    #[test]
    fn scroll_end_uses_zero_pixels_for_the_requested_terminal_phase() {
        let recorder = Arc::new(Recorder::default());
        let actions = actions_with(Arc::new(PassingProbe), &recorder);
        actions.scroll_end(ScrollPhase::DragEnd).unwrap();
        assert_eq!(
            recorder.take(),
            vec![format!(
                "scroll_pixels:0,0:{:?}",
                Some(ScrollPhase::DragEnd)
            )]
        );
    }
}
