/**
 * Plan limit rings in the header.
 */
import { state, esc, $ } from './core.js';
import { hm, time, ago } from './helpers.js';

export const WINDOW_MS = { five_hour: 5 * 3600000, seven_day: 7 * 86400000 };

export function limitInfo(key) {
  const L = state.limits; const w = L && L[key];
  if (!w) return null;
  const now = Date.now();
  const reset = w.resetsAt && w.resetsAt <= now;
  const used = reset ? 0 : w.used;
  const win = WINDOW_MS[key];
  let elapsed = null, hitAt = null;
  if (win && w.resetsAt && !reset) {
    const start = w.resetsAt - win;
    elapsed = Math.min(100, Math.max(0, ((now - start) / win) * 100));
    const rate = used / Math.max(1, now - start);
    if (rate > 0) { const t = now + (100 - used) / rate; if (t < w.resetsAt) hitAt = t; }
  }
  const level = used >= 90 ? 'crit' : used >= 75 ? 'warn' : '';
  return { ...w, key, used, left: Math.max(0, 100 - used), reset, elapsed, hitAt, level, stale: now - (L.updatedAt || 0) > (L.source === 'api' ? 10 : 30) * 60000 };
}

export function until(ms) { const m = Math.max(0, Math.round((ms - Date.now()) / 60000)); if (m >= 1440) return Math.floor(m / 1440) + 'd ' + Math.floor((m % 1440) / 60) + 'h'; return hm(ms - Date.now()); }

export function resetText(x) { if (!x.resetsAt) return ''; const d = new Date(x.resetsAt); const same = d.toDateString() === new Date().toDateString(); return (same ? '' : d.toLocaleDateString([], { weekday: 'short' }) + ' ') + time(x.resetsAt); }

export function limitsChips() {
  const L = state.limits || {}; const ls = state.limitsSources || {};
  const age = L.updatedAt ? Date.now() - L.updatedAt : null;
  const src = L.source === 'api' ? 'usage API' : 'status line';
  const parts = [];
  if (ls.source !== 'statusline' && ls.apiStatus && !ls.apiStatus.ok) parts.push(`<span class="limchip err" title="Usage API: ${esc(ls.apiStatus.error)} (last try ${esc(ago(new Date(ls.apiStatus.at).toISOString()))}). Showing older numbers from ${esc(src)}.">API error</span>`);
  if (age != null && age > 10 * 60000) {
    const hint = L.source !== 'api' ? ' Chat windows (Orca, desktop app) do not run status lines: switch the source to Usage API in the usage panel.' : '';
    parts.push(`<span class="limchip ${age > 60 * 60000 ? 'old' : ''}" title="These numbers are from ${esc(new Date(L.updatedAt).toLocaleString())} via ${esc(src)}.${esc(hint)}">as of ${esc(ago(new Date(L.updatedAt).toISOString()))}</span>`);
  }
  return parts.join('');
}

export function renderRings() {
  const el = $('#rings');
  const infos = ['five_hour', 'seven_day'].map(limitInfo).filter(Boolean);
  if (!infos.length) {
    const br = state.bridge; const seen = br && Date.now() - br.lastSeen < 24 * 3600000; const ls = state.limitsSources || {};
    let txt = 'limits: not connected', tip = 'The status line bridge has not reported yet. Run /taskboard-limits once, then send any message in a Claude Code session, or pick Usage API as the source in the usage panel.';
    if (ls.source !== 'statusline' && ls.source && ls.apiStatus && !ls.apiStatus.ok) { txt = 'limits: API error'; tip = 'Usage API: ' + ls.apiStatus.error; }
    else if (ls.source === 'api') { txt = 'limits: loading…'; tip = 'Waiting for the first answer from the usage API (macOS may ask for Keychain access).'; }
    else if (seen) { txt = 'limits: no data'; tip = 'The status line bridge runs, but Claude Code sends no plan limits (only with a Pro/Max login, after the first response in a session).'; }
    el.innerHTML = `<span class="limtxt">${esc(txt)}</span>`; el.title = tip;
    return;
  }
  const asOf = (state.limits.updatedAt ? `updated ${ago(new Date(state.limits.updatedAt).toISOString())}` : '') + ` via ${state.limits.source === 'api' ? 'usage API' : 'status line'}`;
  el.innerHTML = infos.map((x) => {
    const c = x.level === 'crit' ? 'var(--block)' : x.level === 'warn' ? 'var(--doing)' : 'var(--done)';
    const noData = x.stale && x.reset;
    const label = x.key === 'five_hour' ? '5 h' : 'week';
    const sub = noData ? 'no current data' : x.resetsAt && !x.reset ? `${label} · ${x.key === 'five_hour' ? 'resets in ' + until(x.resetsAt) : resetText(x)}` : label;
    const tip = `${x.key === 'five_hour' ? '5-hour window' : 'Weekly window'}: ${Math.round(x.used)}% used, ${Math.round(x.left)}% left` + (x.resetsAt && !x.reset ? ` · resets ${resetText(x)} (in ${until(x.resetsAt)})` : '') + (x.hitAt ? ` · at this pace reached around ${resetText({ resetsAt: x.hitAt })}` : '') + ` · ${asOf}`;
    return `<span class="ring${x.stale ? ' stale' : ''}" title="${esc(tip)}"><svg viewBox="0 0 28 28"><circle cx="14" cy="14" r="11" fill="none" stroke="var(--hi)" stroke-width="4"/><circle cx="14" cy="14" r="11" fill="none" stroke="${noData ? 'var(--fnt)' : c}" stroke-width="4" stroke-linecap="round" stroke-dasharray="${noData ? 0 : (x.left / 100) * 69.1} 69.1"/></svg><span><span class="rv">${noData ? '–' : Math.round(x.left) + '% left'}</span><small>${esc(sub)}</small></span></span>`;
  }).join('') + limitsChips();
  el.title = 'Plan limits · open usage';
}
