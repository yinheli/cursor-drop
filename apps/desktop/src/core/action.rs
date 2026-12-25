#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ActionError {
    AccessibilityMissing,
    SecureInput,
    ClipboardRead,
    ClipboardWrite,
    PasteFailed,
    EnterFailed,
    KeyFailed,
    MouseFailed,
    TargetNotFocused,
}

impl ActionError {
    pub(crate) fn code(self) -> &'static str {
        match self {
            Self::AccessibilityMissing => "accessibility_missing",
            Self::SecureInput => "secure_input",
            Self::ClipboardRead => "clipboard_read",
            Self::ClipboardWrite => "clipboard_write",
            Self::PasteFailed => "paste_failed",
            Self::EnterFailed => "enter_failed",
            Self::KeyFailed => "key_failed",
            Self::MouseFailed => "mouse_failed",
            Self::TargetNotFocused => "target_not_focused",
        }
    }

    pub(crate) fn message(self) -> &'static str {
        match self {
            Self::AccessibilityMissing => "Accessibility permission is required",
            Self::SecureInput => "Secure input is active",
            Self::ClipboardRead => "Failed to read clipboard",
            Self::ClipboardWrite => "Failed to write clipboard",
            Self::PasteFailed => "Failed to simulate paste",
            Self::EnterFailed => "Text was pasted, but the follow-up key failed",
            Self::KeyFailed => "Failed to simulate key press",
            Self::MouseFailed => "Failed to simulate mouse input",
            Self::TargetNotFocused => "Cursor Drop is in front; focus the target text field first",
        }
    }

    pub(crate) fn from_code(code: &str) -> Option<Self> {
        match code {
            "accessibility_missing" => Some(Self::AccessibilityMissing),
            "secure_input" => Some(Self::SecureInput),
            "clipboard_read" => Some(Self::ClipboardRead),
            "clipboard_write" => Some(Self::ClipboardWrite),
            "paste_failed" => Some(Self::PasteFailed),
            "enter_failed" => Some(Self::EnterFailed),
            "key_failed" => Some(Self::KeyFailed),
            "mouse_failed" => Some(Self::MouseFailed),
            "target_not_focused" => Some(Self::TargetNotFocused),
            _ => None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct ActionFailure {
    pub(crate) error: ActionError,
    pub(crate) detail: Option<String>,
}

impl ActionFailure {
    pub(crate) fn new(error: ActionError) -> Self {
        Self {
            error,
            detail: None,
        }
    }

    pub(crate) fn code(&self) -> &'static str {
        self.error.code()
    }
}

pub(crate) fn failure_message(code: &str) -> &'static str {
    ActionError::from_code(code)
        .map(ActionError::message)
        .unwrap_or("Internal paste error")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_action_error_round_trips_through_its_protocol_code() {
        let errors = [
            ActionError::AccessibilityMissing,
            ActionError::SecureInput,
            ActionError::ClipboardRead,
            ActionError::ClipboardWrite,
            ActionError::PasteFailed,
            ActionError::EnterFailed,
            ActionError::KeyFailed,
            ActionError::MouseFailed,
            ActionError::TargetNotFocused,
        ];
        for error in errors {
            let code = error.code();
            assert_eq!(ActionError::from_code(code), Some(error));
            assert_eq!(failure_message(code), error.message());
        }
        assert_eq!(failure_message("secure_input"), "Secure input is active");
        assert_eq!(failure_message("internal"), "Internal paste error");
        assert_eq!(failure_message("unknown"), "Internal paste error");
    }
}
