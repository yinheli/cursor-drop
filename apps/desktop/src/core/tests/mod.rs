mod agents;
mod input_ws;
mod keys;
mod messages;
mod pairing;
mod ping;
mod quick_actions;
mod service;
mod stats;
mod target_events;
mod themes;
mod tls;
mod windows;

use std::fs;
use std::net::TcpListener;
use std::path::Path;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use super::action::{ActionError, ActionFailure};
use super::input::{MouseButton, ScrollDelta, ScrollPhase, ZoomPhase};
use super::keys::{KeyChord, KeyId, Modifiers};
use super::paste::PasteSuffix;
use super::{Backend, Lang, PasteStatus, PortError, PortFallback, ServiceError};
use crate::core::test_support::*;
