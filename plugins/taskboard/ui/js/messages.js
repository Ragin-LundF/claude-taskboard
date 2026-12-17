/**
 * Messages to agents, diffs, the decision log, the day summary and the away strip (1.18).
 */
import { $, S, esc, state, loaded } from './core.js';
import { colorFor, when, namesOf, shownName, fmtTok } from './helpers.js';
import { taskById, inProject } from './views.js';
import { durShort } from './traces.js';
import { renderSide, openSide } from './modal.js';
import { presence, sessionsOf } from './pets.js';

export function sendMsg() {
  const i = $('#msgIn'); if (!i || !i.value.trim()) return;
  const to = i.dataset.msgto; const text = i.value.trim();
  op('sendMessage', { project: i.dataset.msgproj, to, taskId: i.dataset.msgtask, text }).then(() => { S.msgOpen = false; renderSide(); toast(`Message to ${to} sent; it arrives with the next step`, 'ok'); }).catch(alertError);
}

/** 1.23: "Open chat" on a card whose agent runs a session on the board. */
export function detailChat(t, mto) {
  if (S.editing || t.status === 'done') return '';
  let s = null; try { s = presence.find((p) => p.card === t.id && p.state !== 'ended') || (mto ? sessionsOf(mto, t.project)[0] : null); } catch {}
  return s ? `<button class="btn sm" data-chatopen="${esc(s.session)}" title="See ${esc(s.name)}'s conversation live and write to it (C)">Open chat</button>` : '';
}

export function openDiff(task, file) {
  S.diff = { task, file, data: null }; renderSide();
  fetch(`/api/diff?task=${encodeURIComponent(task)}&file=${encodeURIComponent(file)}`).then((r) => r.json()).then((j) => { if (S.diff && S.diff.file === file) { S.diff.data = j; renderSide(); } })
    .catch(() => { if (S.diff) { S.diff.data = { error: 'The diff could not be loaded.' }; renderSide(); } });
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); } catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch {} ta.remove();
  }
}

export const decProjectDefault = () => (state.projects[S.project] ? S.project : Object.keys(state.projects)[0]);

export function openDecisions(project) {
  if (!project) return;
  S.decProject = project; S.decMd = null; S.decQ = ''; S.decCard = ''; S.decAlt = false; openSide('decisions');
  op('decisions', { project }).then((r) => { S.decMd = r.markdown; if (S.side === 'decisions') renderSide(); }).catch(alertError);
}

export function decisionsHtml() {
  const p = S.decProject; const name = projName(p);
  const all = (state.questions || []).filter((q) => q.project === p && q.status === 'answered' && !q.hidden && q.kind !== 'TestPlan').sort((a, b) => String(b.answeredAt).localeCompare(String(a.answeredAt)));
  const cardIds = [...new Set(all.map((q) => q.taskId).filter(Boolean))];
  const f = (S.decQ || '').toLowerCase();
  const qs = all.filter((q) => (!S.decCard || q.taskId === S.decCard) && (!f || (q.question + ' ' + (q.answer || '') + ' ' + (q.askedBy || '')).toLowerCase().includes(f)));
  return `<div class="dhd"><div class="row"><span class="chip"><i style="background:${colorFor(p)}"></i>${esc(name)}</span><span class="sp"></span>
        <button class="btn sm" data-deccopy ${S.decMd ? '' : 'disabled'}>Copy as Markdown</button><button class="btn sm" data-decwrite title="Writes DECISIONS.md into the project folder. A DECISIONS.md written by someone else is never replaced.">Write DECISIONS.md</button><button class="x" data-close aria-label="Close">✕</button></div>
      <h2 class="dtitle">Decisions</h2><div class="muted">${all.length} answered question${all.length === 1 ? '' : 's'}, newest first. Nothing is written until you click Write.</div>
      <div class="decf"><input id="decQ" type="search" placeholder="Search questions and answers" value="${esc(S.decQ || '')}" aria-label="Search decisions"><select id="decCard" aria-label="Filter by card"><option value="">All cards</option>${cardIds.map((id) => { const t = taskById(id); return `<option value="${esc(id)}" ${S.decCard === id ? 'selected' : ''}>${esc(id)}${t ? ' ' + esc(t.title) : ''}</option>`; }).join('')}</select></div>
      ${S.decAlt ? `<div class="decf"><span class="muted">DECISIONS.md belongs to someone else. Write to:</span><input id="decName" value="DECISIONS-taskboard.md" maxlength="80" aria-label="File name"><button class="btn sm pri" data-decwrite>Write</button></div>` : ''}</div>
      <div class="sb det">${qs.length ? qs.map((q) => { const t = q.taskId && taskById(q.taskId); return `<div class="dec"><small>${esc(q.id)} · ${esc(q.askedBy || 'agent')} asked · ${esc(when(q.answeredAt))}${t ? ` · <button class="lnk" data-sel="${esc(t.id)}">${esc(t.id)} ${esc(t.title)}</button>` : ''}</small><b>${esc(q.question)}</b><span>${esc(q.answer || '')}</span></div>`; }).join('') : (all.length ? '<div class="muted">No decision matches.</div>' : '<div class="muted">No answered questions in this project yet.</div>')}</div>`;
}

export const projName = (p) => (state.projects[p] ? state.projects[p].name : String(p || '').split('/').pop());

export const isToday = (iso) => iso && new Date(iso).toDateString() === new Date().toDateString();

/** The day as plain Markdown, per project: finished, in progress, in review, blocked, open questions, reworks, tokens. 0 tokens. */
export function daySummary() {
  const line = (t) => `- ${t.id} ${t.title}${namesOf(t).length ? ` (${namesOf(t).map(shownName).join(', ')})` : ''}`;
  const out = [`# Day summary ${new Date().toLocaleDateString()}`, ''];
  const projects = Object.keys(state.projects).filter((p) => inProject(p));
  for (const p of projects) {
    const tasks = state.tasks.filter((t) => t.project === p);
    const done = tasks.filter((t) => t.status === 'done' && isToday(t.finishedAt || t.statusSince));
    const prog = tasks.filter((t) => t.status === 'in_progress' && !t.archived);
    const rev = tasks.filter((t) => t.status === 'review' && !t.archived);
    const blk = tasks.filter((t) => t.status === 'blocked' && !t.archived);
    const rw = tasks.filter((t) => (t.reworks || []).some((r) => isToday(r.at)));
    const oq = (state.questions || []).filter((q) => q.project === p && q.status === 'open' && !q.hidden);
    const tok = tasks.reduce((a, t) => a + (t.work || []).filter((w) => isToday(w.from)).reduce((b, w) => b + (w.tokens || 0), 0), 0);
    if (!done.length && !prog.length && !rev.length && !blk.length && !oq.length && !rw.length && !tok) continue;
    out.push(`## ${state.projects[p].name}`, '');
    out.push(`**Finished (${done.length})**`, ...(done.length ? done.map(line) : ['- nothing yet']), '');
    if (prog.length) out.push(`**In progress (${prog.length})**`, ...prog.map(line), '');
    if (rev.length) out.push(`**In review (${rev.length})**`, ...rev.map(line), '');
    if (blk.length) out.push(`**Blocked (${blk.length})**`, ...blk.map((t) => line(t) + (t.note ? `: ${t.note.split('\n')[0]}` : '')), '');
    if (rw.length) out.push(`**Sent back today (${rw.length})**`, ...rw.map(line), '');
    if (oq.length) out.push(`**Open questions (${oq.length})**`, ...oq.map((q) => `- ${q.id} ${q.question.split('\n')[0]}`), '');
    if (tok) out.push(`Tokens on cards today: ${fmtTok(tok)}`, '');
  }
  if (out.length === 2) out.push('Nothing happened today.');
  return out.join('\n').trim() + '\n';
}

export function copyDaySummary() { copyText(daySummary()).then(() => toast('Day summary copied as Markdown', 'ok')); }

// "While you were away": the browser keeps a compact snapshot in localStorage while the page is visible.
// After 15 minutes or more hidden (or closed), it compares and lists what changed (browser only, 0 tokens).
export const AWAY_MIN = 15 * 60000;

export let away = null;

export let awayChecked = false;

export const snapNow = () => ({ at: Date.now(), tasks: Object.fromEntries(state.tasks.map((t) => [t.id, [t.status, (t.reworks || []).length, t.agentAlive === false ? 0 : 1]])), qs: (state.questions || []).filter((q) => q.status === 'open').map((q) => q.id) });

export function saveSnap() { if (!document.hidden && loaded) { try { localStorage.setItem('tb.awaySnap', JSON.stringify(snapNow())); } catch { /* storage off */ } } }

export function readSnap() { try { return JSON.parse(localStorage.getItem('tb.awaySnap') || 'null'); } catch { return null; } }

export function computeAway(snap) {
  if (!snap || !snap.tasks) return;
  const items = [];
  for (const t of state.tasks) {
    if (!inProject(t.project) || t.archived) continue;
    const was = snap.tasks[t.id]; const st = was ? (Array.isArray(was) ? was[0] : was) : null;
    const rw = Array.isArray(was) ? was[1] : (t.reworks || []).length; const alive = Array.isArray(was) ? was[2] : 1;
    if ((t.reworks || []).length > rw) items.push([t.id, 'sent back', t]);
    else if (st !== t.status && t.status === 'done') items.push([t.id, 'finished', t]);
    else if (st !== t.status && t.status === 'review') items.push([t.id, 'to review', t]);
    else if (st !== t.status && t.status === 'blocked') items.push([t.id, 'blocked', t]);
    else if (t.status === 'in_progress' && t.agentAlive === false && (st !== 'in_progress' || alive)) items.push([t.id, 'agent stopped', t]);
    else if (st && st !== t.status && t.status === 'in_progress') items.push([t.id, 'started', t]);
  }
  const seenQ = new Set(snap.qs || []);
  const newQ = (state.questions || []).filter((q) => q.status === 'open' && !q.hidden && !q.later && inProject(q.project) && !seenQ.has(q.id) && (!snap.qs ? q.createdAt > new Date(snap.at).toISOString() : true)).length;
  away = items.length || newQ ? { items, newQ, seen: new Set(), mins: Math.round((Date.now() - snap.at) / 60000) } : null;
  renderAway();
}

export function awaySeen(id) { if (!away) return; away.seen.add(id); if (away.items.every((x) => away.seen.has(x[0])) && !away.newQ) away = null; renderAway(); }

export function dismissAway() { away = null; renderAway(); }

export function renderAway() {
  const el = $('#away'); if (!el) return;
  if (!away) { el.hidden = true; el.innerHTML = ''; return; }
  const lbl = { finished: '✓', 'to review': '◎', blocked: '!', started: '▶', 'sent back': '↺', 'agent stopped': '■' };
  const cls = { blocked: 'red', 'agent stopped': 'red', finished: 'green', 'sent back': 'violet' };
  el.hidden = false;
  el.innerHTML = `<span class="muted">While you were away (${durShort(away.mins * 60000)}):</span>${away.items.filter((x) => !away.seen.has(x[0])).slice(0, 8).map(([id, k, t]) => `<button class="xchip ${cls[k] || ''}" data-awaygo="${esc(id)}" title="${esc(t.title)}: ${esc(k)}">${lbl[k]} ${esc(id)} ${esc(k)}</button>`).join('')}${away.items.length > 8 ? `<span class="muted">+${away.items.length - 8} more</span>` : ''}${away.newQ ? `<button class="xchip amber" data-awayinbox>${away.newQ} new question${away.newQ > 1 ? 's' : ''}</button>` : ''}<span class="sp"></span><button class="x" data-awayx aria-label="Dismiss" title="Dismiss (Esc)">✕</button>`;
}

/** Called after each state update: the first one compares with the stored snapshot, later ones refresh it. */
export function awayTick() {
  if (!loaded) return;
  if (!awayChecked) { awayChecked = true; const s0 = readSnap(); if (s0 && Date.now() - s0.at >= AWAY_MIN) computeAway(s0); }
  saveSnap();
}

export async function op(name, args) {
  const r = await fetch('/api/op', { method: 'POST', headers: { 'content-type': 'application/json', 'x-taskboard': '1' }, body: JSON.stringify({ op: name, args }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
  return j.result;
}

export function toast(text, kind = 'ok', ms = 4500) {
  const el = document.createElement('div'); el.className = `toast ${kind}`; el.textContent = text;
  $('#toasts').appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, ms);
}

export function alertError(err) { console.error(err); toast(err.message || String(err), 'err', 7000); }

/** Inline Markdown only (code, bold, italic, links); the text is escaped first. */
export const mdi = (t) => esc(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*\w])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
  .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');

/** Small, safe Markdown: text is escaped first, then formatted (headings, lists, task lists, code, tables, quotes, links). */
export function md(src, opts = {}) {
  let ck = 0; // checklist items in order, numbered like the server does (bullet lists only)
  const inline = (t) => esc(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*\w])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  const lines = String(src || '').replace(/\r/g, '').split('\n'); const out = []; let i = 0;
  const listRe = /^\s*([-*+]|\d+[.)])\s+/;
  while (i < lines.length) {
    const l = lines[i];
    if (/^\s*```/.test(l)) { const b = []; i++; while (i < lines.length && !/^\s*```/.test(lines[i])) b.push(lines[i++]); i++; out.push(`<pre><code>${esc(b.join('\n'))}</code></pre>`); continue; }
    const h = /^(#{1,4})\s+(.*)/.exec(l); if (h) { const n = Math.min(4, h[1].length); out.push(`<h${n}>${inline(h[2])}</h${n}>`); i++; continue; }
    if (/^\s*(---+|\*\*\*+)\s*$/.test(l)) { out.push('<hr>'); i++; continue; }
    if (/^\s*\|/.test(l)) {
      const rows = []; while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(lines[i++].trim());
      const cells = (r) => r.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const body = rows.filter((r, n) => !(n === 1 && /^\|[\s:|-]+\|?$/.test(r)));
      out.push(`<div class="tw"><table><thead><tr>${cells(body[0]).map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.slice(1).map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (/^\s*>\s?/.test(l)) { const b = []; while (i < lines.length && /^\s*>\s?/.test(lines[i])) b.push(lines[i++].replace(/^\s*>\s?/, '')); out.push(`<blockquote>${inline(b.join(' '))}</blockquote>`); continue; }
    if (listRe.test(l)) {
      const ol = /^\s*\d/.test(l); const items = [];
      while (i < lines.length && listRe.test(lines[i])) items.push(lines[i++].replace(listRe, ''));
      out.push(`<${ol ? 'ol' : 'ul'}>${items.map((it) => {
        const t = /^\[( |x|X)\]\s+(.*)/.exec(it); if (!t) return `<li>${inline(it)}</li>`;
        const on = t[1] !== ' '; const n = ol ? -1 : ck++;
        const box = opts.task && n >= 0 ? `<input type="checkbox" data-ck="${n}" data-task="${esc(opts.task)}" ${on ? 'checked' : ''} title="${on ? 'Mark as not done' : 'Mark as done'}">` : `<input type="checkbox" disabled ${on ? 'checked' : ''}>`;
        return `<li class="task${on ? ' done' : ''}">${box}<span>${inline(t[2])}</span></li>`;
      }).join('')}</${ol ? 'ol' : 'ul'}>`);
      continue;
    }
    if (!l.trim()) { i++; continue; }
    const para = []; while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|\s*```|\s*\||\s*>|\s*([-*+]|\d+[.)])\s)/.test(lines[i])) para.push(lines[i++]);
    out.push(`<p>${para.map(inline).join('<br>')}</p>`);
  }
  return out.join('');
}

export const checklist = (src) => { const m = String(src || '').match(/^\s*[-*+]\s+\[( |x|X)\]/gm) || []; return { total: m.length, done: m.filter((x) => /\[[xX]\]/.test(x)).length }; };

/** Wires this part of the page: event handlers, timers. main.js calls it once, in page order. */
export function setup() {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { const s0 = readSnap(); if (s0 && Date.now() - s0.at >= AWAY_MIN) computeAway(s0); saveSnap(); }
  });
  setInterval(saveSnap, 60000);
  document.addEventListener('click', (e) => { if (e.target.closest('[data-awayinbox]')) { if (away) away.newQ = 0; awaySeen('__'); openSide('inbox'); } });
  // test hook: simulate a long absence (used by the end-to-end test only)
  window.__tbDay = () => daySummary();
  window.__tbAway = (snapTasks, mins) => computeAway({ at: Date.now() - mins * 60000, tasks: snapTasks });
}
