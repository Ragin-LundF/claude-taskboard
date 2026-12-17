/**
 * Header, agents (crew) and the board columns.
 */
import { state, store, esc, $, S, checked, loaded, pending } from './core.js';
import { colorFor, avatar, fmtTok } from './helpers.js';
import { op, toast, alertError } from './messages.js';
import { inProject, openQuestions, crewList, kidsOf } from './views.js';
import { renderRings } from './limits.js';
import { needsCards, isPaused } from './traces.js';
import { render } from './modal.js';
import { renderTitle, sessionsOf } from './pets.js';

export function projStats(p) {
  const l = state.tasks.filter((t) => !t.archived && t.project === p && t.status !== 'done');
  return { open: l.length, by: ['todo', 'in_progress', 'review', 'blocked'].map((s) => l.filter((t) => t.status === s).length), wait: (state.questions || []).filter((q) => q.status === 'open' && !q.hidden && q.project === p).length };
}

export const pins = () => { try { return JSON.parse(store.get('pins', '[]')).filter((p) => state.projects[p]); } catch { return []; } };

export const recents = () => { try { return JSON.parse(store.get('recent', '[]')).filter((p) => state.projects[p]); } catch { return []; } };

export function projRows(filter) {
  const f = filter.trim().toLowerCase();
  const row = (p) => {
    const v = state.projects[p]; const st = projStats(p); const pinned = pins().includes(p);
    return `<button class="pr" role="option" data-proj="${esc(p)}" title="${esc(p)}"><i class="sw" style="background:${colorFor(p)}"></i><span><b>${esc(v.name)}${v.missing ? ' <span class="miss" title="This folder no longer exists">folder not found</span>' : ''}</b><span class="mb">${st.by.map((n, i) => (n ? `<i style="flex:${n};background:var(${['--todo', '--doing', '--rev', '--block'][i]})"></i>` : '')).join('') || '<i style="flex:1;background:var(--hi)"></i>'}</span></span><span class="c">${st.wait ? `<span class="cnt" title="${st.wait} open question${st.wait > 1 ? 's' : ''}">${st.wait}</span>` : st.open + ' open'}</span><span class="star${pinned ? ' on' : ''}" data-pin="${esc(p)}" role="button" title="${pinned ? 'Unpin' : 'Pin to the top'}">${pinned ? '★' : '☆'}</span><span class="rm" data-rmproj="${esc(p)}" role="button" title="Remove ${esc(v.name)} from the board" aria-label="Remove ${esc(v.name)} from the board"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/></svg></span></button>`;
  };
  const all = Object.keys(state.projects).sort((a, b) => state.projects[a].name.localeCompare(state.projects[b].name));
  if (f) { const m = all.filter((p) => (p + ' ' + state.projects[p].name).toLowerCase().includes(f)); return m.length ? m.map(row).join('') : '<div class="empty" style="margin:6px">No project matches</div>'; }
  const pn = pins(); const rc = recents().filter((p) => !pn.includes(p)).slice(0, 3);
  const allOpen = state.tasks.filter((t) => !t.archived && t.status !== 'done').length;
  return `<button class="pr" data-proj="__all"><i class="sw" style="background:conic-gradient(var(--todo),var(--rev),var(--doing),var(--done))"></i><span><b>All projects</b></span><span class="c">${allOpen} open</span><span></span><span></span></button>`
    + (pn.length ? `<h6>Pinned</h6>${pn.map(row).join('')}` : '') + (rc.length ? `<h6>Recent</h6>${rc.map(row).join('')}` : '') + `<h6>All ${all.length}</h6>${all.map(row).join('')}`;
}

export let projIdx = 0;
export function assignProjIdx(v) { projIdx = v; }

export function projHi() { const rs = [...document.querySelectorAll('#projList .pr')]; projIdx = Math.max(0, Math.min(projIdx, rs.length - 1)); rs.forEach((r, i) => r.classList.toggle('act', i === projIdx)); if (rs[projIdx]) rs[projIdx].scrollIntoView({ block: 'nearest' }); }

export function placePop(pop, anchor, alignRight) {
  const r = anchor.getBoundingClientRect(); const w = pop.offsetWidth || 380;
  pop.style.top = (r.bottom + 8) + 'px';
  pop.style.left = Math.max(10, Math.min(alignRight ? r.right - w : r.left, window.innerWidth - w - 10)) + 'px';
}

export function closePops() { ['#projPop', '#crewPop', '#notifyPop'].forEach((s) => $(s).classList.remove('open')); }

export function openProjPop() {
  const pop = $('#projPop'); if (pop.classList.contains('open')) { pop.classList.remove('open'); return; }
  closePops(); $('#projQ').value = ''; $('#projList').innerHTML = projRows(''); projIdx = 0;
  pop.classList.add('open'); placePop(pop, $('#projBtn')); projHi(); $('#projQ').focus();
}

export function setProject(p) {
  S.project = p; S.agent = null; checked.clear(); store.set('project', S.project);
  if (p !== '__all') store.set('recent', JSON.stringify([p, ...recents().filter((x) => x !== p)].slice(0, 6)));
  const u = new URL(location.href); if (S.project === '__all') u.searchParams.delete('project'); else u.searchParams.set('project', S.project); history.replaceState(null, '', u);
  $('#projPop').classList.remove('open'); render();
}

export function hudHtml() {
  const fin = state.tasks.filter((t) => t.status === 'done' && inProject(t.project) && t.finishedAt);
  const day0 = new Date(); day0.setHours(0, 0, 0, 0); const D = 86400000;
  const days = [6, 5, 4, 3, 2, 1, 0].map((d) => { const a = day0.getTime() - d * D; return fin.filter((t) => { const x = Date.parse(t.finishedAt); return x >= a && x < a + D; }).length; });
  let streak = 0; for (let i = days[6] ? 6 : 5; i >= 0 && days[i]; i--) streak++;
  const max = Math.max(1, ...days);
  const rev = state.tasks.filter((t) => !t.archived && t.status === 'review' && inProject(t.project)).length;
  return `<div><b>${days[6]}</b><small>finished today</small></div><div class="bars" title="Finished cards, last 7 days: ${days.join(' · ')}">${days.map((n) => `<i style="height:${2 + Math.round(n / max * 18)}px"></i>`).join('')}</div>
      <div class="wk"><b>${streak}</b><small>day streak</small></div><div class="wk"><b>${rev}</b><small>to review</small></div>`;
}

export function renderHeader() {
  if (loaded && S.project !== '__all' && !state.projects[S.project]) {
    S.project = '__all'; store.set('project', '__all');
    const u = new URL(location.href); if (u.searchParams.has('project')) { u.searchParams.delete('project'); history.replaceState(null, '', u); }
  }
  const pv = state.projects[S.project];
  $('#projName').textContent = pv ? pv.name : 'All projects';
  $('#projSw').style.background = pv ? colorFor(S.project) : 'conic-gradient(var(--todo),var(--rev),var(--doing),var(--done))';
  const other = pv ? (state.questions || []).filter((q) => q.status === 'open' && !q.hidden && !q.later && q.project !== S.project).length : 0;
  $('#projWait').hidden = !other; $('#projWait').textContent = other; $('#projWait').title = `${other} open question${other === 1 ? '' : 's'} in other projects`;
  if ($('#projPop').classList.contains('open')) { $('#projList').innerHTML = projRows($('#projQ').value); projHi(); }
  $('#hud').innerHTML = hudHtml();
  const open = openQuestions().filter((q) => !pending[q.id] && q.kind !== 'Info');
  const n = openQuestions().filter((q) => !pending[q.id]).length + needsCards().length;
  $('#inboxBtn').classList.toggle('blocking', openQuestions().some((q) => q.blocking && !pending[q.id]));
  $('#inboxCnt').textContent = n; $('#inboxCnt').style.display = n ? '' : 'none';
  const waiting = (state.waiters || []).some((w) => inProject(w.project));
  $('#inboxBtn').classList.toggle('waiting', waiting); $('#inboxBtn').classList.toggle('has', n > 0);
  $('#inboxBtn').title = waiting ? 'An agent is waiting for your answer' : `${open.length} open question${open.length === 1 ? '' : 's'} (I)`;
  const allOpen = (state.questions || []).filter((q) => q.status === 'open' && !q.hidden && !q.later && !pending[q.id]).length;
  try { renderTitle(); } catch { document.title = (allOpen ? `(${allOpen}) ` : '') + 'Taskboard'; }
  renderRings();
}

export const CREW_LBL = { paused: 'paused', working: 'working', waiting: 'waiting for you', stopped: 'stopped', reviewing: 'in review', blocked: 'blocked', asking: 'has questions', idle: 'idle' };

export function renderCrew() {
  const list = crewList();
  const btn = $('#crew');
  btn.hidden = !list.length;
  btn.innerHTML = `<span class="stack">${list.slice(0, 5).map((a) => `<span class="av" title="${esc(a.name)}: ${CREW_LBL[a.st]}">${avatar(a.name, a.project)}<b class="${a.st}"></b></span>`).join('')}</span>${list.length ? `<span class="n">${list.length} agent${list.length > 1 ? 's' : ''}</span>` : ''}`;
  btn.title = list.map((a) => `${a.name}: ${CREW_LBL[a.st]}`).join('\n');
  $('#agentChip').innerHTML = S.agent ? `<button class="agentchip" data-agent="${esc(S.agent)}" title="Show all cards">Only ${esc(S.agent)} ✕</button>` : '';
  const fm = document.activeElement && document.activeElement.id === 'crewMsgIn' ? { v: document.activeElement.value, p: document.activeElement.selectionStart } : null;
  const keepV = $('#crewMsgIn') ? $('#crewMsgIn').value : '';
  $('#crewPop').innerHTML = list.map((a) => {
    const kids = a.cur ? kidsOf(a.cur.id) : [];
    const pr = kids.length ? kids.filter((k) => k.status === 'done').length / kids.length : null;
    const what = a.cur ? `${a.cur.id} ${a.cur.title}` : a.asking ? `${a.asking} open question${a.asking > 1 ? 's' : ''}` : 'no card in progress';
    return `<button class="pod${S.agent === a.name ? ' on' : ''}" data-agent="${esc(a.name)}" title="${S.agent === a.name ? 'Show all cards' : `Show only ${esc(a.name)}'s cards`}">
        <span class="av">${avatar(a.name, a.project)}${pr != null ? `<svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="20" fill="none" stroke="var(--hi)" stroke-width="2.5"/><circle cx="22" cy="22" r="20" fill="none" stroke="var(--done)" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="${pr * 125.7} 125.7"/></svg>` : ''}</span>
        <span><span class="who">${esc(a.name)} <span class="st ${a.st}">${CREW_LBL[a.st]}</span>${a.tokens ? `<span class="tk">${fmtTok(a.tokens)} tok</span>` : ''}</span><span class="what">${esc(what)}</span></span></button>${crewActs(a)}`;
  }).join('') || '<div class="empty">No agent is active</div>';
  const ci = $('#crewMsgIn'); if (ci) { ci.value = fm ? fm.v : keepV; if (fm) { ci.focus(); try { ci.selectionStart = ci.selectionEnd = fm.p; } catch {} } }
}

/** Pause / Continue / Message under each agent in the crew popover. */
export function crewActs(a) {
  if (!a.project || a.project === '__all' || !state.projects[a.project]) return '';
  const key = `${a.project}|${a.name}`; const paused = isPaused(a.project, a.name);
  return `<div class="podacts">${paused ? `<button class="btn sm" data-resumea="${esc(key)}" title="${esc(a.name)} continues">Continue</button>` : `<button class="btn sm" data-pausea="${esc(key)}" title="${esc(a.name)} finishes the current step, then waits">Pause</button>`}<button class="btn sm${S.crewMsg === key ? ' pri' : ''}" data-msga="${esc(key)}" title="Send ${esc(a.name)} a short message">Message</button>${crewChat(a)}</div>
      ${S.crewMsg === key ? `<div class="msgrow"><input id="crewMsgIn" maxlength="500" placeholder="Message to ${esc(a.name)}, arrives with the next step" data-msgto="${esc(a.name)}" data-msgproj="${esc(a.project)}" data-msgtask="${esc(a.cur ? a.cur.id : '')}"><button class="btn sm pri" data-crewsend>Send</button></div>` : ''}`;
}

/** 1.23: Chat opens the live chat window of the agent's running session. */
export function crewChat(a) {
  let s = null; try { s = sessionsOf(a.name, a.project)[0]; } catch {}
  return s ? `<button class="btn sm" data-chatopen="${esc(s.session)}" title="See ${esc(a.name)}'s conversation live and write to it">Chat</button>` : '';
}

export function sendCrewMsg() {
  const i = $('#crewMsgIn'); if (!i || !i.value.trim()) return;
  const to = i.dataset.msgto;
  op('sendMessage', { project: i.dataset.msgproj, to, taskId: i.dataset.msgtask || null, text: i.value.trim() }).then(() => { S.crewMsg = null; i.value = ''; renderCrew(); toast(`Message to ${to} sent; it arrives with the next step`, 'ok'); }).catch(alertError);
}

/** Wires this part of the page: event handlers, timers. main.js calls it once, in page order. */
export function setup() {
  document.addEventListener('click', (e) => { if (e.target.closest('[data-crewsend]')) { e.stopPropagation(); sendCrewMsg(); } });
  document.addEventListener('keydown', (e) => { if (e.target.id === 'crewMsgIn') { if (e.key === 'Enter') { e.preventDefault(); sendCrewMsg(); } else if (e.key === 'Escape') { e.stopPropagation(); S.crewMsg = null; renderCrew(); } } }, true);
  // dependency chips light up the card they wait for
  document.addEventListener('mouseover', (e) => { const d = e.target.closest && e.target.closest('[data-dep]'); document.querySelectorAll('.card.dephl').forEach((c) => c.classList.remove('dephl')); if (d) { const c = document.querySelector(`.card[data-id="${CSS.escape(d.dataset.dep)}"]`); if (c) c.classList.add('dephl'); } });
}
