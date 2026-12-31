use serde::{Deserialize, Serialize};

pub const SWECHA_PORTAL_URL: &str = "https://corpus.swecha.org/tools/audio-proofreading";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortalScripts {
    pub inspect_snapshot_js: String,
    pub click_load_batch_js: String,
    pub click_submit_all_js: String,
    pub click_next_page_js: String,
}

pub fn swecha_portal_scripts() -> PortalScripts {
    PortalScripts {
        inspect_snapshot_js: r#"(() => {
  const hasPw = Boolean(document.querySelector('input[type="password"]'));
  const cards = Array.from(document.querySelectorAll('[data-testid^="record-card-"]'))
    .filter(el => /^record-card-\d+$/.test(el.getAttribute('data-testid') || '') && (!el.getClientRects || el.getClientRects().length > 0));
  const body = document.body ? (document.body.innerText || '') : '';
  const needsLogin = /\/(login|signin|sign-in)(\/|$)/i.test(location.pathname) || hasPw;
  const onProofreading = location.origin === 'https://corpus.swecha.org' && location.pathname.replace(/\/$/, '') === '/tools/audio-proofreading';
  const noRecords = /No audio records needing ASR proofreading/i.test(body);
  const hasLoadBtn = Boolean(
    Array.from(document.querySelectorAll('button')).find(
      b => /^((?:load|fetch|get)(?:\s+(?:the|a))?\s+(?:next\s+|new\s+|another\s+)?batch|try fetching again|next batch)$/i.test((b.innerText || '').trim())
        && !b.disabled && b.getAttribute('aria-disabled') !== 'true'
        && (!b.getClientRects || b.getClientRects().length > 0)
    )
  );
  const records = cards.map(el => {
    const m = (el.getAttribute('data-testid') || '').match(/^record-card-(\d+)$/);
    const idx = m ? Number(m[1]) : -1;
    const badge = el.querySelector('[data-testid="record-progress-' + idx + '"]')?.innerText || '';
    const prog = badge.match(/(\d+)\s*\/\s*(\d+)\s*actioned/i);
    const actioned = prog ? (Number(prog[2]) > 0 && Number(prog[1]) >= Number(prog[2])) : false;
    const processed = Boolean(el.querySelector('[data-testid="record-processed-' + idx + '"]')) || actioned;
    const source = el.querySelector('[data-testid="source-sentence-' + idx + '"]')?.innerText?.trim() || '';
    const audioSrc = (el.querySelector('audio')?.src || '').split('?')[0];
    return { id: idx + '|' + audioSrc + '|' + source, idx, processed, source, audioSrc };
  }).filter(r => r.idx >= 0).sort((a, b) => a.idx - b.idx);

  const pendingCardCount = records.filter(r => !r.processed).length;
  const submitReady = Array.from(document.querySelectorAll('button')).some(
    b => /^(submit all|retry failed)/i.test((b.innerText || '').trim())
      && !b.disabled && b.getAttribute('aria-disabled') !== 'true'
      && (!b.getClientRects || b.getClientRects().length > 0)
  );
  const batchKey = records.map(r => r.id).join('||');
  const hasNextBtn = Array.from(document.querySelectorAll('button')).some(b => /^next$/i.test((b.innerText || '').trim()) && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && b.getClientRects().length > 0);
  const isBusy = Boolean(document.querySelector('[aria-busy="true"]'))
    || /(?:loading|fetching|submitting) (?:the |next |a )?batch/i.test(body);
  const submissionConfirmed = /(?:successfully submitted|submitted successfully|batch (?:submission )?(?:complete|successful)|submission successful)/i.test(body);
  return JSON.stringify({
    authenticated: !needsLogin,
    onProofreading,
    cardCount: records.length,
    pendingCardCount,
    batchKey,
    submitReady,
    hasNextBtn,
    noRecords,
    hasLoadBtn,
    isBusy,
    networkOnline: navigator.onLine !== false,
    submissionConfirmed,
    records
  });
})()"#.to_string(),
        click_load_batch_js: r#"(() => {
  const b = Array.from(document.querySelectorAll('button')).find(
    b => /^((?:load|fetch|get)(?:\s+(?:the|a))?\s+(?:next\s+|new\s+|another\s+)?batch|try fetching again|next batch)$/i.test((b.innerText || '').trim())
      && !b.disabled && b.getAttribute('aria-disabled') !== 'true'
  );
  if (!b) return false;
  b.click();
  return true;
})()"#.to_string(),
        click_submit_all_js: r#"(() => {
  const b = Array.from(document.querySelectorAll('button')).find(
    b => /^(submit all|retry failed)/i.test((b.innerText || '').trim())
      && !b.disabled && b.getAttribute('aria-disabled') !== 'true'
  );
  if (!b) return false;
  b.click();
  return true;
})()"#.to_string(),
        click_next_page_js: r#"(() => {
  const b = Array.from(document.querySelectorAll('button')).find(b => /^next$/i.test((b.innerText || '').trim()) && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && b.getClientRects().length > 0);
  if (!b) return false;
  b.click();
  return true;
})()"#.to_string(),
    }
}

pub fn click_fast_yes_js(idx: u32) -> String {
    format!(
        r#"(() => {{
  const el = document.querySelector('[data-testid="record-card-{idx}"]');
  if (!el) return JSON.stringify({{ ok: false, error: 'CARD_NOT_FOUND' }});
  const btn = Array.from(el.querySelectorAll('button')).find(b => /^yes$/i.test((b.innerText || '').trim()) && !b.disabled);
  if (!btn) {{
    const processed = Boolean(el.querySelector('[data-testid="record-processed-{idx}"]'));
    return JSON.stringify({{ ok: processed, alreadyProcessed: processed, error: processed ? null : 'YES_BTN_MISSING' }});
  }}
  btn.click();
  return JSON.stringify({{ ok: true, pending: true }});
}})()"#
    )
}

pub fn redact_sensitive(input: &str) -> String {
    let mut out = input.to_string();
    for key in ["token=", "auth=", "cookie=", "password=", "Signature=", "Key-Pair-Id="] {
        if let Some(pos) = out.find(key) {
            let prefix = &out[..pos + key.len()];
            let rest = &out[pos + key.len()..];
            let end = rest.find(['&', ' ', '\n']).unwrap_or(rest.len());
            out = format!("{prefix}[REDACTED]{}", &rest[end..]);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redacts_tokens_and_query_secrets() {
        let s = "https://cdn.example.org/a.wav?token=supersecret123&ok=1";
        let r = redact_sensitive(s);
        assert!(!r.contains("supersecret123"));
        assert!(r.contains("[REDACTED]"));
    }
}
