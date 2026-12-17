/**
 * Reports (1.21): timeline, insights, release drafts.
 */
import { S, state, esc } from './core.js';
import { hm, workerOf, shownName, avatar, time, fmtTok, ago, when, colorFor } from './helpers.js';
import { md, op } from './messages.js';
import { inProject, tokTotal, taskById } from './views.js';
import { durShort } from './traces.js';

export const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function timelineHtml() {
  const day = S.tlDay || dayKey(new Date());
  const d0 = new Date(day + 'T00:00').getTime(); const d1 = d0 + 86400000; const nowMs = Date.now();
  const lanes = {}; const lane = (n) => (lanes[n] = lanes[n] || { name: n, project: null, bars: [] });
  const clip = (a, b) => [Math.max(a, d0), Math.min(b, d1)];
  for (const t of state.tasks) {
    if (!inProject(t.project)) continue;
    for (const w of t.work || []) {
      const a = Date.parse(w.from); const b = w.to ? Date.parse(w.to) : nowMs; const [x, y] = clip(a, b);
      if (y > x) { const l = lane(w.name || 'Agent'); l.project = t.project; l.bars.push(['w', x, y, `${t.id} ${t.title} · working ${hm(b - a)}`]); }
    }
    if (t.status === 'blocked' && workerOf(t)) { const a = Date.parse(t.statusSince || t.updatedAt); const [x, y] = clip(a, nowMs); if (y > x) { const l = lane(workerOf(t)); l.project = t.project; l.bars.push(['b', x, y, `${t.id} blocked: ${t.note || ''}`]); } }
  }
  for (const q of state.questions || []) {
    if (q.hidden || !inProject(q.project) || !q.askedBy) continue;
    const a = Date.parse(q.createdAt); const b = q.answeredAt ? Date.parse(q.answeredAt) : (q.status === 'open' && !q.later ? nowMs : a); const [x, y] = clip(a, b);
    if (y > x) lane(q.askedBy).bars.push(['q', x, y, `${q.id} waiting for you ${hm(b - a)}: ${q.question}`]);
  }
  const list = Object.values(lanes).sort((x, y) => x.name.localeCompare(y.name));
  const pct = (v) => ((v - d0) / 864000).toFixed(3);
  const label = new Date(d0).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  return `<div style="display:flex;align-items:center;gap:8px"><button class="btn sm" data-tlday="-1" aria-label="Day before">‹</button><b style="font-size:14px">${esc(label)}</b><button class="btn sm" data-tlday="1" aria-label="Day after" ${day === dayKey(new Date()) ? 'disabled' : ''}>›</button>${day !== dayKey(new Date()) ? '<button class="lnk" data-tlday="0">Today</button>' : ''}<span class="sp" style="flex:1"></span><span class="tleg"><span><i style="background:var(--doing)"></i>working</span><span><i style="background:var(--todo)"></i>waiting for you</span><span><i style="background:var(--block)"></i>blocked</span></span></div>
      ${list.length ? `<div class="tlx">${[0, 3, 6, 9, 12, 15, 18, 21, 24].map((h) => `<span style="left:${h / 24 * 100}%">${h}</span>`).join('')}</div>
      ${list.map((l) => `<div class="tlane"><span class="who" title="${esc(shownName(l.name))}"><span class="av">${avatar(l.name, l.project)}</span>${esc(shownName(l.name))}</span><span class="trk">${l.bars.map(([k, x, y, tip]) => `<i class="${k}" style="left:${pct(x)}%;width:${((y - x) / 864000).toFixed(3)}%" title="${esc(time(x))}–${esc(time(y))} ${esc(tip)}"></i>`).join('')}</span></div>`).join('')}`
    : '<div class="empty">No agent worked, waited or was blocked on this day.</div>'}`;
}

export function insightsHtml() {
  const ts = state.tasks.filter((t) => inProject(t.project));
  const parents = new Set(ts.map((t) => t.parentId).filter(Boolean));
  const rew = ts.filter((t) => (t.reworks || []).length).sort((a, b) => b.reworks.length - a.reworks.length).slice(0, 6);
  const byFile = {}; for (const t of ts) for (const f of t.findings || []) if (f.file) byFile[f.file] = (byFile[f.file] || 0) + 1;
  const files = Object.entries(byFile).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const spans = [];
  for (const t of ts) for (const r of t.reviews || []) {
    const a = Date.parse(r.at); const back = (t.reworks || []).filter((x) => x.from === 'review' && Date.parse(x.at) > a).map((x) => Date.parse(x.at));
    const fin = t.finishedAt && Date.parse(t.finishedAt) > a ? [Date.parse(t.finishedAt)] : [];
    const end = Math.min(...back, ...fin); if (Number.isFinite(end)) spans.push(end - a);
  }
  const avgRev = spans.length ? spans.reduce((x, y) => x + y, 0) / spans.length : null;
  const done = ts.filter((t) => t.status === 'done' && !parents.has(t.id));
  const tokDone = done.map((t) => tokTotal(t)).filter((x) => x > 0);
  const avgTok = tokDone.length ? tokDone.reduce((x, y) => x + y, 0) / tokDone.length : null;
  const days = []; for (let i = 13; i >= 0; i--) { const d = new Date(Date.now() - i * 86400000); const k = dayKey(d); days.push([k, done.filter((t) => t.finishedAt && dayKey(new Date(t.finishedAt)) === k).length]); }
  const mx = Math.max(1, ...days.map((x) => x[1]));
  const findings = ts.reduce((a, t) => a + (t.findings || []).length, 0);
  return `<div class="tiles"><div class="tile"><b>${done.length}</b><small>cards finished</small></div><div class="tile"><b>${ts.filter((t) => (t.reworks || []).length).length}</b><small>cards reopened at least once</small></div>
      <div class="tile"><b>${avgRev != null ? durShort(avgRev) : '–'}</b><small>average time in Review${spans.length ? ` (${spans.length} round${spans.length > 1 ? 's' : ''})` : ''}</small></div><div class="tile"><b>${avgTok != null ? fmtTok(avgTok) : '–'}</b><small>tokens per finished card</small></div><div class="tile"><b>${findings}</b><small>review findings</small></div></div>
      <div class="sec"><h4>Finished per day, last 14 days</h4><div class="days14">${days.map(([k, n]) => `<i style="height:${n / mx * 100}%" title="${esc(k)}: ${n}"></i>`).join('')}</div></div>
      <div class="sec"><h4>Sent back most often</h4><div class="lst">${rew.length ? rew.map((t) => `<div><button class="chip" data-sel="${esc(t.id)}">${esc(t.id)}</button><span>${esc(t.title)}</span><span class="n">↺ ${t.reworks.length}</span></div>`).join('') : '<span class="muted">No card was sent back.</span>'}</div></div>
      <div class="sec"><h4>Files with the most review findings</h4><div class="lst">${files.length ? files.map(([f, n]) => `<div><code>${esc(f)}</code><span class="n">${n}</span></div>`).join('') : '<span class="muted">No findings with a file yet.</span>'}</div></div>`;
}

export const relCache = {};

export function releaseHtml() {
  if (!state.projects[S.project]) return '<div class="empty">Pick a project (P) to group its finished cards into a release.</div>';
  S.relSel = S.relSel || new Set();
  const cards = state.tasks.filter((t) => t.project === S.project && t.status === 'done' && !t.release).sort((a, b) => String(b.finishedAt).localeCompare(String(a.finishedAt))).slice(0, 100);
  const rels = (state.releases || []).filter((r) => r.project === S.project).slice().reverse();
  return `<div class="sec"><h4>Finished, not in a release<span class="chip">${cards.length}</span><span class="sp"></span>${cards.length ? `<button class="lnk" data-relall>${cards.every((t) => S.relSel.has(t.id)) ? 'None' : 'All'}</button>` : ''}</h4>
      ${cards.length ? cards.map((t) => `<label class="relrow"><input type="checkbox" data-relsel="${esc(t.id)}" ${S.relSel.has(t.id) ? 'checked' : ''}><span class="chip">${esc(t.id)}</span><span class="t">${esc(t.title)}</span>${t.committed ? `<span class="xchip" title="${esc(t.committed.hash)}">committed</span>` : ''}<small class="muted">${esc(ago(t.finishedAt))}</small></label>`).join('') : '<div class="muted">Every finished card is in a release.</div>'}
      ${cards.length ? `<div style="display:flex;gap:8px;margin-top:8px"><input id="relVer" placeholder="Version, e.g. 1.4.0" maxlength="40" value="${esc(S.relVer || '')}"><button class="btn sm pri" data-relmake>Create release${S.relSel.size ? ` (${S.relSel.size})` : ''}</button></div>` : ''}</div>
      ${rels.map((r) => { const dr = relCache[r.id]; return `<div class="box sec"><h4>${esc(r.version)}<span class="chip">${r.cards.length} card${r.cards.length === 1 ? '' : 's'}</span><span class="muted" style="font-weight:400;font-size:12px">${esc(when(r.at))}</span><span class="sp"></span><button class="lnk" data-relshow="${esc(r.id)}">${S.relOpen === r.id ? 'Hide' : 'Show draft'}</button><button class="lnk" data-relcopy="${esc(r.id)}">Copy</button><button class="lnk" data-relwrite="${esc(r.id)}" title="Writes .taskboard/releases/${esc(r.version)}.md in the project">Write draft</button><button class="lnk" data-reldel="${esc(r.id)}">${S.relDel === r.id ? 'Click again to remove' : 'Remove'}</button></h4>
        ${S.relOpen === r.id ? (dr ? `<div class="md">${md(dr.replace(/^<!--.*-->\n/, ''))}</div>` : '<div class="muted">Loading…</div>') : `<div class="muted" style="font-size:12.5px">${r.cards.map((id) => { const t = taskById(id); return esc(t ? `${id} ${t.title}` : id); }).join(' · ')}</div>`}</div>`; }).join('')}`;
}

export function rulesHtml() {
  const pv = state.projects[S.project]; if (!pv) return '';
  return `<div class="box rules"><b style="font-size:13px">Rules for ${esc(pv.name)}</b><label><input type="checkbox" data-popt="approvePlans" ${pv.approvePlans ? 'checked' : ''}>Approve plans first</label><label><input type="checkbox" data-popt="reviewGate" ${pv.reviewGate === false ? '' : 'checked'}>Gate before Review</label><span class="muted" style="flex-basis:100%;font-size:12px">Approve plans: an agent's new plan waits in To do until you approve it in the inbox. Gate: agents can move a card to Review only with its checklist done, tests not failing and no open findings.</span></div>`;
}

export function reportsHtml() {
  if (!['tl', 'ins', 'rel'].includes(S.rtab)) S.rtab = 'tl';
  const body = S.rtab === 'tl' ? timelineHtml() : S.rtab === 'ins' ? insightsHtml() : releaseHtml();
  return `<div class="sh"><h2>Reports</h2><span class="seg" style="margin-left:6px">${[['tl', 'Timeline'], ['ins', 'Insights'], ['rel', 'Release']].map(([k, l]) => `<button class="${S.rtab === k ? 'on' : ''}" data-rtab="${k}">${l}</button>`).join('')}</span>${S.project === '__all' ? '<span class="chip">all projects</span>' : `<span class="chip"><i style="background:${colorFor(S.project)}"></i>${esc((state.projects[S.project] || {}).name || '')}</span>`}<span class="sp"></span><button class="x" data-close aria-label="Close">✕</button></div>
      <div class="sb rp">${rulesHtml()}${body}</div>`;
}

export async function releaseDraft(id) { if (!relCache[id]) { const r = await op('releaseDraft', { id }); relCache[id] = r.markdown; } return relCache[id]; }
