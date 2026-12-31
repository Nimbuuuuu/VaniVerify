use serde::{Deserialize, Serialize};
use vani_batch_manager::{BatchState, BatchTracker};
use vani_recovery_engine::ProgressWatchdog;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionConfig {
    pub batch_limit: u32,
    pub max_retries: u32,
    pub auto_submit: bool,
    pub max_recovery_attempts: u32,
    pub stall_timeout_ms: u64,
}

impl Default for SessionConfig {
    fn default() -> Self {
        Self {
            batch_limit: 0, // 0 = unlimited
            max_retries: 2,
            auto_submit: true,
            max_recovery_attempts: 6,
            stall_timeout_ms: 8_000,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ErrorCode {
    None,
    NoInternet,
    PortalLoginRequired,
    SessionExpired,
    NextBatchUnavailable,
    PortalStructureChanged,
    SubmissionPending,
    BackgroundRestricted,
    RecoveryUnsuccessful,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionStats {
    pub processed_records: u64,
    pub unverified_fast_yes: u64,
    pub confirmed_submissions: u64,
    pub failed_actions: u64,
    pub recovery_count: u64,
    pub started_at_ms: u64,
    pub last_activity_ms: u64,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityEvent {
    pub timestamp_ms: u64,
    pub kind: String,
    pub state: BatchState,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionCheckpoint {
    pub version: u32,
    pub state: BatchState,
    pub config: SessionConfig,
    pub stats: SessionStats,
    pub tracker: BatchTracker,
    pub watchdog: ProgressWatchdog,
    pub error_code: ErrorCode,
    pub error_message: Option<String>,
    pub timeline: Vec<ActivityEvent>,
    #[serde(default)]
    pub submit_in_flight: bool,
    #[serde(default)]
    pub submit_page_key: String,
    #[serde(default)]
    pub submit_started_ms: u64,
}

impl SessionCheckpoint {
    pub fn push_event(&mut self, ts_ms: u64, kind: &str, msg: &str) {
        self.timeline.insert(
            0,
            ActivityEvent {
                timestamp_ms: ts_ms,
                kind: kind.to_string(),
                state: self.state,
                message: msg.to_string(),
            },
        );
        if self.timeline.len() > 80 {
            self.timeline.truncate(80);
        }
    }
}
