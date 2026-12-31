use serde::{Deserialize, Serialize};
use vani_batch_manager::{BatchState, BatchTracker, PendingClick, PortalSnapshot, RecordInfo};
use vani_recovery_engine::{ProgressWatchdog, RecoveryDecision};
use vani_session_manager::{ActivityEvent, ErrorCode, SessionCheckpoint, SessionConfig, SessionStats};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "SCREAMING_SNAKE_CASE")]
pub enum EngineCommand {
    Wait { delay_ms: u64 },
    ClickFastYes { idx: u32, record_id: String },
    ClickLoadBatch,
    ClickSubmitAll,
    ClickNextPage,
    RefreshPortal,
    PromptSignIn,
    RequestUserAction { error_code: ErrorCode, message: String },
    CompleteSession,
    Stopped,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineTickResult {
    pub state: BatchState,
    pub command: EngineCommand,
    pub stats: SessionStats,
    pub error_code: ErrorCode,
    pub error_message: Option<String>,
    pub timeline: Vec<ActivityEvent>,
}

pub struct VaniEngine {
    pub state: BatchState,
    pub config: SessionConfig,
    pub stats: SessionStats,
    pub tracker: BatchTracker,
    pub watchdog: ProgressWatchdog,
    pub error_code: ErrorCode,
    pub error_message: Option<String>,
    pub timeline: Vec<ActivityEvent>,
    pub submit_in_flight: bool,
    submit_page_key: String,
    submit_started_ms: u64,
    next_recovery_ms: u64,
    last_page_advance_ms: Option<u64>,
    last_page_key: String,
    page_advance_attempts: u32,
}

impl VaniEngine {
    pub fn new(config: SessionConfig, now_ms: u64) -> Self {
        let watchdog = ProgressWatchdog::new(now_ms, config.stall_timeout_ms, config.max_recovery_attempts);
        Self {
            state: BatchState::Idle,
            config,
            stats: SessionStats {
                started_at_ms: now_ms,
                last_activity_ms: now_ms,
                ..Default::default()
            },
            tracker: BatchTracker::default(),
            watchdog,
            error_code: ErrorCode::None,
            error_message: None,
            timeline: Vec::new(),
            submit_in_flight: false,
            submit_page_key: String::new(),
            submit_started_ms: 0,
            next_recovery_ms: 0,
            last_page_advance_ms: None,
            last_page_key: String::new(),
            page_advance_attempts: 0,
        }
    }

    fn transition(&mut self, next: BatchState, now_ms: u64) {
        if self.state != next && self.state.can_transition_to(next) {
            self.state = next;
            self.watchdog.note_state_change(now_ms);
        }
    }

    fn log_event(&mut self, now_ms: u64, kind: &str, msg: &str) {
        self.timeline.insert(
            0,
            ActivityEvent {
                timestamp_ms: now_ms,
                kind: kind.to_string(),
                state: self.state,
                message: msg.to_string(),
            },
        );
        if self.timeline.len() > 80 {
            self.timeline.truncate(80);
        }
    }

    pub fn start(&mut self, now_ms: u64) {
        self.stats = SessionStats {
            started_at_ms: now_ms,
            last_activity_ms: now_ms,
            ..Default::default()
        };
        self.tracker = BatchTracker::default();
        self.watchdog = ProgressWatchdog::new(now_ms, self.config.stall_timeout_ms, self.config.max_recovery_attempts);
        self.error_code = ErrorCode::None;
        self.error_message = None;
        self.submit_in_flight = false;
        self.submit_page_key.clear();
        self.submit_started_ms = 0;
        self.next_recovery_ms = 0;
        self.last_page_advance_ms = None;
        self.last_page_key.clear();
        self.page_advance_attempts = 0;
        self.state = BatchState::Authenticating;
        self.log_event(now_ms, "SESSION", "Fast Verify session started (model-free mode)");
    }

    pub fn pause(&mut self, now_ms: u64) {
        if !matches!(self.state, BatchState::Idle | BatchState::Stopped | BatchState::Completed) {
            self.transition(BatchState::Paused, now_ms);
            self.log_event(now_ms, "PAUSED", "Session paused by user");
        }
    }

    pub fn resume(&mut self, now_ms: u64) {
        if matches!(self.state, BatchState::Paused | BatchState::UserActionRequired) {
            self.watchdog.note_progress(now_ms, &self.tracker.last_batch_key);
            self.error_code = ErrorCode::None;
            self.error_message = None;
            self.page_advance_attempts = 0;
            self.next_recovery_ms = 0;
            self.transition(BatchState::WaitingForBatch, now_ms);
            self.log_event(now_ms, "RESUMED", "Session resumed");
        }
    }

    pub fn stop(&mut self, now_ms: u64) {
        self.transition(BatchState::Stopped, now_ms);
        self.log_event(now_ms, "STOPPED", "Session stopped cleanly");
    }

    pub fn note_yes_dispatched(&mut self, record: &RecordInfo, now_ms: u64) {
        let key = self.tracker.scoped_key(record);
        self.tracker.pending_clicks.insert(
            key.clone(),
            PendingClick {
                record_key: key,
                idx: record.idx,
                source: record.source.clone(),
                started_ms: now_ms,
            },
        );
        self.transition(BatchState::WaitingForConfirmation, now_ms);
    }

    pub fn note_yes_confirmed(&mut self, record: &RecordInfo, now_ms: u64) {
        self.tracker.mark_confirmed(record);
        self.stats.processed_records += 1;
        self.stats.unverified_fast_yes += 1;
        self.stats.last_activity_ms = now_ms;
        self.watchdog.note_progress(now_ms, &self.tracker.last_batch_key);
    }

    pub fn note_action_failed(&mut self, record: &RecordInfo, reason: &str, now_ms: u64) -> bool {
        self.stats.failed_actions += 1;
        let count = self.tracker.record_retry(record);
        self.log_event(now_ms, "RETRY", &format!("Record {} failed ({reason}), attempt {count}", record.idx + 1));
        count > self.config.max_retries
    }

    pub fn note_submit_dispatched(&mut self, now_ms: u64) {
        self.submit_in_flight = true;
        self.submit_started_ms = now_ms;
        self.transition(BatchState::Submitting, now_ms);
        self.log_event(now_ms, "SUBMIT", "Submitting batch...");
    }

    pub fn note_submit_confirmed(&mut self, now_ms: u64) {
        if !self.submit_in_flight {
            return;
        }
        self.submit_in_flight = false;
        let pending_count = self.tracker.pending_clicks.len() as u64;
        self.stats.processed_records += pending_count;
        self.stats.unverified_fast_yes += pending_count;
        self.stats.confirmed_submissions += 1;
        self.stats.last_activity_ms = now_ms;
        self.tracker.reset_for_new_batch(&self.tracker.last_batch_key.clone());
        self.tracker.after_submit = true;
        self.watchdog.note_progress(now_ms, "");
        // Confirmation is authoritative even if the connection or UI was
        // interrupted while the original submit was in flight.
        self.state = BatchState::SubmissionConfirmed;
        self.error_code = ErrorCode::None;
        self.error_message = None;
        self.log_event(
            now_ms,
            "SUBMITTED",
            &format!("Batch #{} submission confirmed", self.stats.confirmed_submissions),
        );
    }

    pub fn step(&mut self, snapshot: &PortalSnapshot, now_ms: u64) -> EngineTickResult {
        if self.stats.started_at_ms > 0 {
            self.stats.elapsed_ms = now_ms.saturating_sub(self.stats.started_at_ms);
        }

        match self.state {
            BatchState::Idle => return self.result(EngineCommand::Wait { delay_ms: 500 }),
            BatchState::Paused => return self.result(EngineCommand::Wait { delay_ms: 300 }),
            BatchState::Stopped => return self.result(EngineCommand::Stopped),
            BatchState::Completed => return self.result(EngineCommand::CompleteSession),
            BatchState::UserActionRequired => {
                // Observe the portal without sending more actions while stalled.
                // Resume only if the actual page becomes actionable again.
                let ready = snapshot.authenticated && snapshot.network_online &&
                    (snapshot.pending_card_count > 0 || snapshot.submit_ready || (snapshot.has_load_btn && !snapshot.is_busy) || snapshot.has_next_btn);
                if self.submit_in_flight {
                    // Continue reconciliation below; do not submit again.
                } else if self.error_code == ErrorCode::NextBatchUnavailable && ready {
                    self.resume(now_ms);
                } else {
                    return self.result(EngineCommand::Wait { delay_ms: 5000 });
                }
            }
            _ => {}
        }

        if !snapshot.network_online {
            self.error_code = ErrorCode::NoInternet;
            self.error_message = Some("No internet connection.".into());
            self.transition(BatchState::NetworkUnavailable, now_ms);
            return self.result(EngineCommand::Wait { delay_ms: 1500 });
        }

        if !snapshot.authenticated {
            let code = if self.stats.processed_records > 0 {
                ErrorCode::SessionExpired
            } else {
                ErrorCode::PortalLoginRequired
            };
            self.error_code = code;
            self.error_message = Some("Sign in on the Swecha Portal tab to continue.".into());
            self.transition(BatchState::SessionExpired, now_ms);
            return self.result(EngineCommand::PromptSignIn);
        }

        // Recovered connectivity or authentication
        if matches!(self.state, BatchState::NetworkUnavailable | BatchState::SessionExpired) {
            self.error_code = ErrorCode::None;
            self.error_message = None;
            self.transition(BatchState::WaitingForBatch, now_ms);
        }

        // Check batch limit after submission confirmed
        if self.state == BatchState::SubmissionConfirmed {
            if self.config.batch_limit > 0 && self.stats.confirmed_submissions >= self.config.batch_limit as u64 {
                self.transition(BatchState::Completed, now_ms);
                self.log_event(now_ms, "COMPLETED", "Configured batch limit reached");
                return self.result(EngineCommand::CompleteSession);
            }
            self.transition(BatchState::WaitingForBatch, now_ms);
        }

        // Reconcile pending clicks from latest DOM records
        let newly = self.tracker.reconcile_pending(&snapshot.records);
        for rec in newly {
            self.note_yes_confirmed(&rec, now_ms);
        }

        // If a submission was in flight and portal now shows new pending cards OR confirmation banner, confirm it!
        if self.submit_in_flight {
            let new_batch_appeared = snapshot.pending_card_count > 0
                && !snapshot.batch_key.is_empty()
                && !self.submit_page_key.is_empty()
                && snapshot.batch_key != self.submit_page_key;
            if snapshot.submission_confirmed || new_batch_appeared {
                self.note_submit_confirmed(now_ms);
                if self.config.batch_limit > 0 && self.stats.confirmed_submissions >= self.config.batch_limit as u64 {
                    self.transition(BatchState::Completed, now_ms);
                    return self.result(EngineCommand::CompleteSession);
                }
                self.transition(BatchState::WaitingForBatch, now_ms);
            }
            else {
                // An unconfirmed submission must not dispatch another submit or navigate.
                // Slow servers and background scheduling are not submission failures.
                // Preserve the in-flight transaction and observe, never repeat it.
                if now_ms.saturating_sub(self.submit_started_ms) >= 120_000 {
                    self.error_code = ErrorCode::SubmissionPending;
                    self.error_message = Some("Waiting for the portal to confirm your submission. Do not submit it again.".into());
                }
                return self.result(EngineCommand::Wait { delay_ms: 2000 });
            }
        }

        // Detect new batch even if reused card IDs (record-card-0..4) exist & spinner/load button lingers!
        if self.tracker.after_submit && snapshot.pending_card_count > 0 {
            self.tracker.reset_for_new_batch(&snapshot.batch_key);
            self.watchdog.note_progress(now_ms, &snapshot.batch_key);
            self.log_event(
                now_ms,
                "BATCH_READY",
                &format!("New batch ready ({} pending records)", snapshot.pending_card_count),
            );
            self.transition(BatchState::BatchReady, now_ms);
        } else if !self.tracker.after_submit && snapshot.card_count > 0 && matches!(self.state, BatchState::Authenticating | BatchState::WaitingForBatch) {
            if self.tracker.last_batch_key.is_empty() {
                self.tracker.last_batch_key = snapshot.batch_key.clone();
            }
            self.watchdog.note_progress(now_ms, &snapshot.batch_key);
            self.transition(BatchState::BatchReady, now_ms);
        }

        // The mobile portal displays one card per page. Navigate after the visible
        // page is complete; only the final page exposes Submit All.
        if !self.tracker.after_submit && snapshot.card_count > 0
            && snapshot.has_next_btn && !snapshot.submit_ready
            && snapshot.records.iter().all(|r| self.tracker.is_confirmed(r)) {
            if self.last_page_key != snapshot.batch_key {
                self.last_page_key = snapshot.batch_key.clone();
                self.page_advance_attempts = 0;
                self.last_page_advance_ms = None;
                self.watchdog.note_progress(now_ms, &snapshot.batch_key);
            }
            if self.last_page_advance_ms.map_or(true, |last| now_ms.saturating_sub(last) >= 1800) {
                if self.page_advance_attempts >= self.config.max_retries.max(1) {
                    self.error_code = ErrorCode::PortalStructureChanged;
                    self.error_message = Some("The next record page did not open. Check the portal and retry.".into());
                    self.transition(BatchState::UserActionRequired, now_ms);
                    return self.result(EngineCommand::RequestUserAction { error_code: self.error_code, message: self.error_message.clone().unwrap_or_default() });
                }
                self.page_advance_attempts += 1;
                self.last_page_advance_ms = Some(now_ms);
                self.log_event(now_ms, "NEXT_PAGE", "Opening next page of current batch");
                return self.result(EngineCommand::ClickNextPage);
            }
            return self.result(EngineCommand::Wait { delay_ms: 200 });
        }
        // A visible enabled submission control is stronger evidence than a stale
        // waiting timer, but never submit while any visible record is unresolved.
        if !self.tracker.after_submit && snapshot.submit_ready && !snapshot.records.is_empty()
            && snapshot.records.iter().all(|record| self.tracker.is_confirmed(record)) {
            if !self.config.auto_submit {
                self.transition(BatchState::Completed, now_ms);
                return self.result(EngineCommand::CompleteSession);
            }
            self.submit_page_key = snapshot.batch_key.clone();
            self.note_submit_dispatched(now_ms);
            return self.result(EngineCommand::ClickSubmitAll);
        }
        // Watchdog check when waiting or stalled
        if self.watchdog.is_stalled(now_ms, self.state) || (self.state == BatchState::WaitingForBatch && snapshot.pending_card_count == 0) {
            if now_ms < self.next_recovery_ms && snapshot.pending_card_count == 0 && !snapshot.submit_ready {
                return self.result(EngineCommand::Wait { delay_ms: 1000 });
            }
            let rec = self.watchdog.evaluate_recovery(snapshot, self.tracker.after_submit, now_ms);
            match rec {
                RecoveryDecision::ResumeBatchReady => {
                    self.transition(BatchState::BatchReady, now_ms);
                }
                RecoveryDecision::ReconcileSubmission => {
                    self.note_submit_confirmed(now_ms);
                    return self.result(EngineCommand::Wait { delay_ms: 150 });
                }
                RecoveryDecision::ClickLoadBatch => {
                    self.next_recovery_ms = now_ms.saturating_add(10_000);
                    self.stats.recovery_count += 1;
                    self.transition(BatchState::Recovering, now_ms);
                    self.log_event(now_ms, "LOAD", "Loading next batch...");
                    self.transition(BatchState::WaitingForBatch, now_ms);
                    return self.result(EngineCommand::ClickLoadBatch);
                }
                RecoveryDecision::SafeRefreshAfterSubmit => {
                    self.next_recovery_ms = now_ms.saturating_add(15_000);
                    self.stats.recovery_count += 1;
                    self.transition(BatchState::Recovering, now_ms);
                    self.log_event(now_ms, "RECOVER", "Safely refreshing after confirmed submission");
                    self.transition(BatchState::WaitingForBatch, now_ms);
                    return self.result(EngineCommand::RefreshPortal);
                }
                RecoveryDecision::WaitBackoff { delay_ms, .. } => {
                    self.next_recovery_ms = now_ms.saturating_add(delay_ms);
                    return self.result(EngineCommand::Wait { delay_ms });
                }
                RecoveryDecision::MarkNetworkUnavailable => {
                    self.error_code = ErrorCode::NoInternet;
                    self.error_message = Some("No internet connection.".into());
                    self.transition(BatchState::NetworkUnavailable, now_ms);
                    return self.result(EngineCommand::Wait { delay_ms: 1500 });
                }
                RecoveryDecision::MarkSessionExpired => {
                    self.error_code = ErrorCode::SessionExpired;
                    self.error_message = Some("Portal session expired.".into());
                    self.transition(BatchState::SessionExpired, now_ms);
                    return self.result(EngineCommand::PromptSignIn);
                }
                RecoveryDecision::RequestUserIntervention { reason } => {
                    self.error_code = ErrorCode::NextBatchUnavailable;
                    self.error_message = Some(reason.clone());
                    self.transition(BatchState::UserActionRequired, now_ms);
                    self.log_event(now_ms, "RECOVERY_STOP", &reason);
                    return self.result(EngineCommand::RequestUserAction {
                        error_code: ErrorCode::NextBatchUnavailable,
                        message: reason,
                    });
                }
                RecoveryDecision::None => {}
            }
        }

        // Process next unconfirmed pending record
        for rec in &snapshot.records {
            if self.tracker.is_confirmed(rec) {
                continue;
            }
            let scoped = self.tracker.scoped_key(rec);
            if let Some(pending) = self.tracker.pending_clicks.get(&scoped).cloned() {
                if now_ms.saturating_sub(pending.started_ms) < 2000 {
                    self.transition(BatchState::WaitingForConfirmation, now_ms);
                    return self.result(EngineCommand::Wait { delay_ms: 80 });
                }
                self.tracker.pending_clicks.remove(&scoped);
                let exhausted = self.note_action_failed(rec, "Confirmation timed out", now_ms);
                if exhausted {
                    self.error_code = ErrorCode::PortalStructureChanged;
                    self.error_message = Some("Record action could not be confirmed.".into());
                    self.transition(BatchState::UserActionRequired, now_ms);
                    return self.result(EngineCommand::RequestUserAction {
                        error_code: ErrorCode::PortalStructureChanged,
                        message: self.error_message.clone().unwrap_or_default(),
                    });
                }
            }
            self.transition(BatchState::Processing, now_ms);
            return self.result(EngineCommand::ClickFastYes {
                idx: rec.idx,
                record_id: rec.id.clone(),
            });
        }

        // All visible records actioned/pending -> submit if enabled
        if snapshot.submit_ready && !self.tracker.after_submit {
            if !self.config.auto_submit {
                self.transition(BatchState::Completed, now_ms);
                self.log_event(now_ms, "COMPLETE", "Batch ready; auto-submit disabled");
                return self.result(EngineCommand::CompleteSession);
            }
            self.submit_page_key = snapshot.batch_key.clone();
            self.note_submit_dispatched(now_ms);
            return self.result(EngineCommand::ClickSubmitAll);
        }

        self.result(EngineCommand::Wait { delay_ms: 150 })
    }

    pub fn export_checkpoint(&self) -> SessionCheckpoint {
        SessionCheckpoint {
            version: 1,
            state: self.state,
            config: self.config.clone(),
            stats: self.stats.clone(),
            tracker: self.tracker.clone(),
            watchdog: self.watchdog.clone(),
            error_code: self.error_code,
            error_message: self.error_message.clone(),
            timeline: self.timeline.clone(),
            submit_in_flight: self.submit_in_flight,
            submit_page_key: self.submit_page_key.clone(),
            submit_started_ms: self.submit_started_ms,
        }
    }

    pub fn restore_checkpoint(&mut self, cp: SessionCheckpoint) {
        self.state = cp.state;
        self.config = cp.config;
        self.stats = cp.stats;
        self.tracker = cp.tracker;
        self.watchdog = cp.watchdog;
        self.error_code = cp.error_code;
        self.error_message = cp.error_message;
        self.timeline = cp.timeline;
        self.submit_in_flight = cp.submit_in_flight || cp.state == BatchState::Submitting;
        self.submit_page_key = cp.submit_page_key;
        self.submit_started_ms = cp.submit_started_ms;
    }

    fn result(&self, command: EngineCommand) -> EngineTickResult {
        EngineTickResult {
            state: self.state,
            command,
            stats: self.stats.clone(),
            error_code: self.error_code,
            error_message: self.error_message.clone(),
            timeline: self.timeline.clone(),
        }
    }
}
