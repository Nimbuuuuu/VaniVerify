use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use thiserror::Error;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum BatchState {
    Idle,
    Authenticating,
    WaitingForBatch,
    BatchReady,
    Processing,
    WaitingForConfirmation,
    Submitting,
    SubmissionConfirmed,
    Recovering,
    NetworkUnavailable,
    SessionExpired,
    Paused,
    UserActionRequired,
    Stopped,
    Completed,
}

impl BatchState {
    pub fn can_transition_to(self, next: BatchState) -> bool {
        if self == next {
            return true;
        }
        use BatchState::*;
        match self {
            Idle => matches!(next, Authenticating | WaitingForBatch | NetworkUnavailable | Stopped),
            Authenticating => matches!(
                next,
                WaitingForBatch | BatchReady | SessionExpired | NetworkUnavailable | Paused | Stopped
            ),
            WaitingForBatch => matches!(
                next,
                BatchReady | Recovering | SessionExpired | NetworkUnavailable | Paused | Completed | Stopped | UserActionRequired
            ),
            BatchReady => matches!(
                next,
                Processing | Submitting | Paused | Recovering | SessionExpired | NetworkUnavailable | Stopped
            ),
            Processing => matches!(
                next,
                WaitingForConfirmation | Submitting | Recovering | Paused | SessionExpired | NetworkUnavailable | UserActionRequired | Stopped
            ),
            WaitingForConfirmation => matches!(
                next,
                Processing | Submitting | BatchReady | Recovering | Paused | SessionExpired | NetworkUnavailable | UserActionRequired | Stopped
            ),
            Submitting => matches!(
                next,
                SubmissionConfirmed | Recovering | Paused | SessionExpired | NetworkUnavailable | UserActionRequired | Stopped
            ),
            SubmissionConfirmed => matches!(
                next,
                WaitingForBatch | BatchReady | Completed | Paused | Stopped
            ),
            Recovering => matches!(
                next,
                Authenticating | WaitingForBatch | BatchReady | Processing | Submitting | SubmissionConfirmed | NetworkUnavailable | SessionExpired | UserActionRequired | Paused | Completed | Stopped
            ),
            NetworkUnavailable => matches!(
                next,
                Recovering | Authenticating | WaitingForBatch | Paused | Stopped
            ),
            SessionExpired => matches!(
                next,
                Authenticating | WaitingForBatch | Paused | Stopped
            ),
            Paused => matches!(
                next,
                Authenticating | WaitingForBatch | BatchReady | Processing | Recovering | Stopped | Completed
            ),
            UserActionRequired => matches!(
                next,
                Authenticating | WaitingForBatch | Recovering | Paused | Stopped
            ),
            Stopped | Completed => matches!(next, Idle | Authenticating | WaitingForBatch),
        }
    }
}

#[derive(Debug, Error)]
pub enum StateError {
    #[error("invalid transition from {0:?} to {1:?}")]
    InvalidTransition(BatchState, BatchState),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordInfo {
    pub id: String,
    pub idx: u32,
    pub processed: bool,
    pub source: String,
    pub audio_src: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortalSnapshot {
    pub authenticated: bool,
    pub card_count: u32,
    pub pending_card_count: u32,
    pub batch_key: String,
    pub submit_ready: bool,
    #[serde(default)]
    pub has_next_btn: bool,
    pub no_records: bool,
    pub has_load_btn: bool,
    pub is_busy: bool,
    pub network_online: bool,
    pub submission_confirmed: bool,
    #[serde(default)]
    pub records: Vec<RecordInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PendingClick {
    pub record_key: String,
    pub idx: u32,
    pub source: String,
    pub started_ms: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct BatchTracker {
    pub batch_generation: u64,
    pub last_batch_key: String,
    pub after_submit: bool,
    pub confirmed_keys: HashSet<String>,
    pub retries: HashMap<String, u32>,
    pub pending_clicks: HashMap<String, PendingClick>,
}

impl BatchTracker {
    pub fn reset_for_new_batch(&mut self, new_batch_key: &str) {
        self.batch_generation += 1;
        self.last_batch_key = new_batch_key.to_string();
        self.after_submit = false;
        self.confirmed_keys.clear();
        self.retries.clear();
        self.pending_clicks.clear();
    }

    pub fn scoped_key(&self, record: &RecordInfo) -> String {
        format!("gen{}::{}", self.batch_generation, record.id)
    }

    pub fn is_confirmed(&self, record: &RecordInfo) -> bool {
        record.processed || self.confirmed_keys.contains(&self.scoped_key(record))
    }

    pub fn mark_confirmed(&mut self, record: &RecordInfo) {
        let key = self.scoped_key(record);
        self.confirmed_keys.insert(key.clone());
        self.pending_clicks.remove(&key);
    }

    pub fn record_retry(&mut self, record: &RecordInfo) -> u32 {
        let key = self.scoped_key(record);
        let count = self.retries.get(&key).copied().unwrap_or(0) + 1;
        self.retries.insert(key, count);
        count
    }

    pub fn reconcile_pending(&mut self, records: &[RecordInfo]) -> Vec<RecordInfo> {
        let mut newly_confirmed = Vec::new();
        let keys: Vec<String> = self.pending_clicks.keys().cloned().collect();
        for key in keys {
            if let Some(pending) = self.pending_clicks.get(&key).cloned() {
                if let Some(cur) = records
                    .iter()
                    .find(|r| r.idx == pending.idx && (r.source.is_empty() || r.source == pending.source))
                {
                    if cur.processed {
                        self.pending_clicks.remove(&key);
                        self.confirmed_keys.insert(key);
                        newly_confirmed.push(cur.clone());
                    }
                }
            }
        }
        newly_confirmed
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enforces_valid_state_transitions() {
        assert!(BatchState::Idle.can_transition_to(BatchState::Authenticating));
        assert!(BatchState::Submitting.can_transition_to(BatchState::SubmissionConfirmed));
        assert!(!BatchState::Idle.can_transition_to(BatchState::Submitting));
        assert!(!BatchState::WaitingForBatch.can_transition_to(BatchState::SubmissionConfirmed));
    }

    #[test]
    fn handles_reused_card_ids_across_batches() {
        let mut tracker = BatchTracker::default();
        let r = RecordInfo {
            id: "0|audio.wav|hello".into(),
            idx: 0,
            processed: false,
            source: "hello".into(),
            audio_src: "audio.wav".into(),
        };
        tracker.mark_confirmed(&r);
        assert!(tracker.is_confirmed(&r));

        // New batch reuses identical card ID -> generation bump prevents stale skip!
        tracker.reset_for_new_batch("batch-2");
        assert!(!tracker.is_confirmed(&r));
    }
}
