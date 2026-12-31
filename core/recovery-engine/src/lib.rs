use serde::{Deserialize, Serialize};
use vani_batch_manager::{BatchState, PortalSnapshot};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "SCREAMING_SNAKE_CASE")]
pub enum RecoveryDecision {
    None,
    ResumeBatchReady,
    ClickLoadBatch,
    ReconcileSubmission,
    SafeRefreshAfterSubmit,
    WaitBackoff { delay_ms: u64, attempt: u32 },
    MarkNetworkUnavailable,
    MarkSessionExpired,
    RequestUserIntervention { reason: String },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProgressWatchdog {
    pub last_progress_ms: u64,
    pub last_record_change_ms: u64,
    pub last_network_ok_ms: u64,
    pub state_entered_ms: u64,
    pub last_observed_batch_key: String,
    pub recovery_attempts: u32,
    pub refreshes_for_current_wait: u32,
    pub max_recovery_attempts: u32,
    pub stall_timeout_ms: u64,
}

impl ProgressWatchdog {
    pub fn new(now_ms: u64, stall_timeout_ms: u64, max_recovery_attempts: u32) -> Self {
        Self {
            last_progress_ms: now_ms,
            last_record_change_ms: now_ms,
            last_network_ok_ms: now_ms,
            state_entered_ms: now_ms,
            last_observed_batch_key: String::new(),
            recovery_attempts: 0,
            refreshes_for_current_wait: 0,
            max_recovery_attempts,
            stall_timeout_ms,
        }
    }

    pub fn note_progress(&mut self, now_ms: u64, batch_key: &str) {
        self.last_progress_ms = now_ms;
        self.last_network_ok_ms = now_ms;
        self.recovery_attempts = 0;
        self.refreshes_for_current_wait = 0;
        if !batch_key.is_empty() && batch_key != self.last_observed_batch_key {
            self.last_observed_batch_key = batch_key.to_string();
            self.last_record_change_ms = now_ms;
        }
    }

    pub fn note_state_change(&mut self, now_ms: u64) {
        self.state_entered_ms = now_ms;
    }

    pub fn is_stalled(&self, now_ms: u64, state: BatchState) -> bool {
        if !matches!(
            state,
            BatchState::WaitingForBatch | BatchState::WaitingForConfirmation | BatchState::Submitting
        ) {
            return false;
        }
        now_ms.saturating_sub(self.last_progress_ms) >= self.stall_timeout_ms
            || now_ms.saturating_sub(self.state_entered_ms) >= self.stall_timeout_ms
    }

    pub fn evaluate_recovery(
        &mut self,
        snapshot: &PortalSnapshot,
        after_submit: bool,
        now_ms: u64,
    ) -> RecoveryDecision {
        // 1. Check connection
        if !snapshot.network_online {
            return RecoveryDecision::MarkNetworkUnavailable;
        }
        self.last_network_ok_ms = now_ms;

        // 2. Check authentication
        if !snapshot.authenticated {
            return RecoveryDecision::MarkSessionExpired;
        }

        // 3. Reconcile delayed submission confirmation
        if snapshot.submission_confirmed {
            self.note_progress(now_ms, &snapshot.batch_key);
            return RecoveryDecision::ReconcileSubmission;
        }

        // 4. Detect newly available pending records (even if spinners/load buttons remain visible)
        if snapshot.pending_card_count > 0 {
            self.note_progress(now_ms, &snapshot.batch_key);
            return RecoveryDecision::ResumeBatchReady;
        }

        // 5. Click Load Batch if available and not busy
        if snapshot.has_load_btn && !snapshot.is_busy {
            return RecoveryDecision::ClickLoadBatch;
        }

        // 6. Never refresh an unfinished batch! Only safe after confirmed submit when no pending cards exist.
        if after_submit && snapshot.card_count == 0 && !snapshot.has_load_btn && self.refreshes_for_current_wait < 2 {
            self.refreshes_for_current_wait += 1;
            return RecoveryDecision::SafeRefreshAfterSubmit;
        }
        if after_submit && snapshot.card_count > 0 && snapshot.pending_card_count == 0 && !snapshot.submit_ready && self.refreshes_for_current_wait < 2 {
            self.refreshes_for_current_wait += 1;
            return RecoveryDecision::SafeRefreshAfterSubmit;
        }

        // 7. Bounded exponential backoff
        self.recovery_attempts += 1;
        if self.recovery_attempts > self.max_recovery_attempts {
            return RecoveryDecision::RequestUserIntervention {
                reason: "Next batch did not appear after bounded recovery attempts.".into(),
            };
        }

        let exp = self.recovery_attempts.saturating_sub(1).min(4);
        let delay_ms = (1000u64 * (1u64 << exp)).min(15_000);
        RecoveryDecision::WaitBackoff {
            delay_ms,
            attempt: self.recovery_attempts,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn never_refreshes_unfinished_batch_and_respects_backoff_cap() {
        let mut wd = ProgressWatchdog::new(0, 5000, 3);
        let snap = PortalSnapshot {
            authenticated: true,
            network_online: true,
            card_count: 5,
            pending_card_count: 0,
            submit_ready: true, // unfinished batch waiting for submit
            ..Default::default()
        };
        let d = wd.evaluate_recovery(&snap, false, 6000);
        assert!(matches!(d, RecoveryDecision::WaitBackoff { attempt: 1, .. }));
    }

    #[test]
    fn safe_refresh_triggers_only_after_confirmed_submit() {
        let mut wd = ProgressWatchdog::new(0, 5000, 3);
        let snap = PortalSnapshot {
            authenticated: true,
            network_online: true,
            card_count: 5,
            pending_card_count: 0,
            submit_ready: false,
            ..Default::default()
        };
        assert_eq!(wd.evaluate_recovery(&snap, true, 6000), RecoveryDecision::SafeRefreshAfterSubmit);
    }

    #[test]
    fn exhausts_recovery_cleanly_to_user_action_required() {
        let mut wd = ProgressWatchdog::new(0, 5000, 2);
        let snap = PortalSnapshot {
            authenticated: true,
            network_online: true,
            no_records: true,
            ..Default::default()
        };
        assert!(matches!(wd.evaluate_recovery(&snap, false, 6000), RecoveryDecision::WaitBackoff { attempt: 1, .. }));
        assert!(matches!(wd.evaluate_recovery(&snap, false, 8000), RecoveryDecision::WaitBackoff { attempt: 2, .. }));
        assert!(matches!(wd.evaluate_recovery(&snap, false, 12000), RecoveryDecision::RequestUserIntervention { .. }));
    }
}
