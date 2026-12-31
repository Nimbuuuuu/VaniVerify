use vani_batch_manager::{BatchState, PortalSnapshot, RecordInfo};
use vani_rust_engine::{EngineCommand, VaniEngine};
use vani_session_manager::SessionConfig;

fn make_records(count: u32, reused_ids: bool, batch_idx: u64, all_processed: bool) -> Vec<RecordInfo> {
    (0..count)
        .map(|i| {
            let tag = if reused_ids { format!("static-{i}") } else { format!("b{batch_idx}-{i}") };
            RecordInfo {
                id: format!("{i}|https://swecha.org/{tag}.wav|sentence {tag}"),
                idx: i,
                processed: all_processed,
                source: format!("sentence {tag}"),
                audio_src: format!("https://swecha.org/{tag}.wav"),
            }
        })
        .collect()
}

#[test]
fn endurance_1000_batches_with_faults_reused_ids_and_restarts() {
    let cfg = SessionConfig {
        batch_limit: 1000,
        max_retries: 3,
        auto_submit: true,
        max_recovery_attempts: 8,
        stall_timeout_ms: 4_000,
    };
    let mut now = 1_000u64;
    let mut eng = VaniEngine::new(cfg, now);
    eng.start(now);

    let mut batch_num = 0u64;
    let mut steps = 0u64;

    while !matches!(eng.state, BatchState::Completed | BatchState::UserActionRequired | BatchState::Stopped) {
        steps += 1;
        assert!(steps < 200_000, "Possible indefinite stall detected at batch {batch_num}");
        now += 100;

        // Simulate deterministic faults every N steps
        let network_down = steps % 97 == 0;
        let auth_expired = steps % 149 == 0;
        let long_empty_wait = steps % 193 >= 1 && steps % 193 <= 3;

        let recs = if long_empty_wait {
            vec![]
        } else {
            let all_done = eng.tracker.after_submit && steps % 5 == 0;
            make_records(2, true, batch_num, all_done)
        };

        let pending_count = recs.iter().filter(|r| !r.processed && !eng.tracker.is_confirmed(r)).count() as u32;
        let submit_ready = !recs.is_empty() && pending_count == 0 && !eng.tracker.after_submit;

        let snap = PortalSnapshot {
            authenticated: !auth_expired,
            network_online: !network_down,
            card_count: recs.len() as u32,
            pending_card_count: pending_count,
            batch_key: format!("batch-{batch_num}"),
            submit_ready,
            has_next_btn: false,
            no_records: recs.is_empty(),
            has_load_btn: recs.is_empty() && steps % 2 == 0,
            is_busy: false,
            submission_confirmed: eng.state == BatchState::Submitting && steps % 3 != 0,
            records: recs.clone(),
        };

        let res = eng.step(&snap, now);
        match res.command {
            EngineCommand::ClickFastYes { idx, .. } => {
                let rec = recs.iter().find(|r| r.idx == idx).unwrap().clone();
                if steps % 41 == 0 {
                    // Delayed UI acceptance -> pending click settled on next tick
                    eng.note_yes_dispatched(&rec, now);
                } else {
                    eng.note_yes_confirmed(&rec, now);
                }
            }
            EngineCommand::ClickSubmitAll => {
                batch_num += 1;
                if steps % 29 != 0 {
                    eng.note_submit_confirmed(now);
                }
                // Otherwise let next tick's submission_confirmed reconcile it!
            }
            _ => {}
        }

        // Simulate periodic service kill/restart + checkpoint restoration every 100 batches
        if batch_num > 0 && batch_num % 100 == 0 && steps % 7 == 0 {
            let cp = eng.export_checkpoint();
            let json = serde_json::to_string(&cp).unwrap();
            let restored: vani_session_manager::SessionCheckpoint = serde_json::from_str(&json).unwrap();
            let mut fresh = VaniEngine::new(SessionConfig::default(), now);
            fresh.restore_checkpoint(restored);
            eng = fresh;
        }
    }

    println!(
        "ENDURANCE_STATS: batches={} batch_num={} processed={} fast_yes={} failed={} recoveries={} steps={}",
        eng.stats.confirmed_submissions,
        batch_num,
        eng.stats.processed_records,
        eng.stats.unverified_fast_yes,
        eng.stats.failed_actions,
        eng.stats.recovery_count,
        steps
    );
    assert_eq!(eng.state, BatchState::Completed);
    assert_eq!(eng.stats.confirmed_submissions, 1000, "Must submit exact 1000 batches without duplicates");
    assert_eq!(eng.stats.processed_records, 2000, "Must process exact 2000 records across 1000 batches");
    assert!(eng.stats.recovery_count > 0, "Recovery paths must have executed during fault injection");
}

#[test]
fn mobile_page_advances_before_final_batch_submission() {
    let mut engine = VaniEngine::new(SessionConfig::default(), 1000);
    engine.start(1000);
    let first = make_records(1, false, 1, true);
    let first_page = PortalSnapshot { authenticated: true, network_online: true, card_count: 1, batch_key: "page-1".into(), has_next_btn: true, is_busy: true, records: first, ..Default::default() };
    assert!(matches!(engine.step(&first_page, 1100).command, EngineCommand::ClickNextPage));
    assert!(matches!(engine.step(&first_page, 1200).command, EngineCommand::Wait { .. }));
    assert_eq!(engine.stats.confirmed_submissions, 0);
    let final_page = PortalSnapshot { authenticated: true, network_online: true, card_count: 1, batch_key: "page-2".into(), submit_ready: true, records: make_records(1, false, 2, true), ..Default::default() };
    assert!(matches!(engine.step(&final_page, 3000).command, EngineCommand::ClickSubmitAll));
    assert!(matches!(engine.step(&final_page, 3100).command, EngineCommand::Wait { .. }));
    assert_eq!(engine.stats.confirmed_submissions, 0);
}

#[test]
fn slow_submission_is_reconciled_after_checkpoint_without_resubmitting() {
    let mut engine = VaniEngine::new(SessionConfig::default(), 1000);
    engine.start(1000);
    let mut page = PortalSnapshot { authenticated: true, network_online: true, card_count: 1, batch_key: "final-page".into(), submit_ready: true, records: make_records(1, false, 1, true), ..Default::default() };
    assert!(matches!(engine.step(&page, 1100).command, EngineCommand::ClickSubmitAll));
    let cp = engine.export_checkpoint();
    let mut restored = VaniEngine::new(SessionConfig::default(), 100_000);
    restored.restore_checkpoint(cp);
    assert!(matches!(restored.step(&page, 140_000).command, EngineCommand::Wait { .. }));
    assert_eq!(restored.stats.confirmed_submissions, 0);
    page.submit_ready = false;
    page.submission_confirmed = true;
    restored.step(&page, 150_000);
    assert_eq!(restored.stats.confirmed_submissions, 1);
    restored.step(&page, 155_000);
    assert_eq!(restored.stats.confirmed_submissions, 1);
}

#[test]
fn new_batch_recovers_without_manual_retry() {
    let mut engine = VaniEngine::new(SessionConfig::default(), 1000);
    engine.start(1000);
    engine.state = BatchState::UserActionRequired;
    engine.error_code = vani_session_manager::ErrorCode::NextBatchUnavailable;
    engine.tracker.after_submit = true;
    let empty = PortalSnapshot { authenticated: true, network_online: true, ..Default::default() };
    assert!(matches!(engine.step(&empty, 2000).command, EngineCommand::Wait { .. }));
    let ready = PortalSnapshot { authenticated: true, network_online: true, card_count: 1, pending_card_count: 1, batch_key: "new-page".into(), records: make_records(1, false, 2, false), ..Default::default() };
    let tick = engine.step(&ready, 6000);
    assert_eq!(tick.error_code, vani_session_manager::ErrorCode::None);
    assert_ne!(tick.state, BatchState::UserActionRequired);
}
