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
