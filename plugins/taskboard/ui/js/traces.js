/**
 * Changed files, test runs, findings, dependencies, pauses and budgets on cards (1.18).
 */
import { state, esc, qInput, S, STATUS, COLUMNS, checked, $ } from './core.js';
import { conflictsOf, workerOf, time, namesOf, colorFor, avatarsStack, avatar, shownName, userSet, money, fmtTok, when, ago } from './helpers.js';
import { checklist } from './messages.js';
import { taskById, inProject, kidsOf, openQuestions, tokTotal, costTotal, visibleTasks, sortFor } from './views.js';
import { addRowHtml } from './templates.js';

export const HOUR = 3600000;

export const COL_LIMIT = { review: 2 * HOUR, blocked: HOUR, in_progress: 6 * HOUR };

export const durShort = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`; };

/** How long a card is in its column, and whether that is unusually long (in progress: since its last update). */
export function colAge(t) {
  const since = Date.parse(t.statusSince || t.updatedAt) || Date.now();
  const age = Date.now() - since;
  const over = t.status === 'in_progress' ? Date.now() - (Date.parse(t.updatedAt) || Date.now()) > COL_LIMIT.in_progress : !!COL_LIMIT[t.status] && age > COL_LIMIT[t.status];
  return { age, over };
}

export const isPaused = (project, name) => !!name && (state.pauses || []).some((x) => x.project === project && x.agent.toLowerCase() === String(name).toLowerCase());

export function budgetPct(t) { if (!t.budget) return null; const u = t.usage ? (t.usage.tokens || 0) + (t.usage.subTokens || 0) : 0; return Math.round(u / t.budget * 100); }

export const openDepsOf = (t) => (t.dependsOn || []).filter((id) => { const d = taskById(id); return d && d.status !== 'done'; });

export const openFindings = (t) => (t.findings || []).filter((f) => !f.fixed);

/** Questions linked to the card that were answered after its work began (the scope may have changed). */
export function scopeChangesOf(t) {
  const start = (t.work || [])[0] && t.work[0].from;
  if (!start) return [];
  return (state.questions || []).filter((q) => q.taskId === t.id && q.answeredAt && q.answeredAt > start && (!t.finishedAt || q.answeredAt < t.finishedAt) && q.kind !== 'TestPlan' && !q.dismissed);
}

/** Files changed since the last review round (all files before the first review). */
export function sinceReview(t) {
  const list = t.reviews || []; const last = t.status === 'review' ? list[list.length - 2] : list[list.length - 1];
  if (!last) return null;
  return new Set((t.files || []).filter((f) => last.files[f.path] !== f.hash).map((f) => f.path));
}

/** At most two extra chips on the card face, by priority (Kreta's rule). */
export function cardChips(t) {
  const out = []; const bp = budgetPct(t);
  const cf = conflictsOf(t); if (cf.length) out.push(`<span class="xchip red" title="${esc(cf.map((c) => `${c.path} also changed on ${c.with}${c.by ? ' by ' + c.by : ''}`).join('\n'))}">file conflict</span>`);
  if (t.planned) out.push(`<span class="xchip violet" title="Part of a plan that waits for your approval (${esc(t.planned)})">plan</span>`);
  if (t.status === 'in_progress' && workerOf(t) && isPaused(t.project, workerOf(t))) out.push(`<span class="xchip pause" title="${esc(workerOf(t))} is paused">paused</span>`);
  if (bp != null && bp >= 100) out.push(`<span class="xchip red" title="Token budget reached: ${bp} %">budget ${bp} %</span>`);
  const of = openFindings(t).length; if (of) out.push(`<span class="xchip amber" title="${of} review finding${of > 1 ? 's' : ''} open">${of} finding${of > 1 ? 's' : ''}</span>`);
  const od = openDepsOf(t); if (od.length) out.push(`<span class="xchip amber" data-dep="${esc(od[0])}" title="Waits for ${esc(od.join(', '))} (open)">waits for ${esc(od[0])}${od.length > 1 ? ` +${od.length - 1}` : ''}</span>`);
  if (t.tests && !t.tests.ok && t.status !== 'done') out.push(`<span class="xchip red" title="Tests failed at ${esc(time(Date.parse(t.tests.at)))}${t.tests.summary ? ': ' + esc(t.tests.summary) : ''}">tests ✗</span>`);
  const sc = scopeChangesOf(t); if (sc.length && t.status !== 'done') out.push(`<span class="xchip violet" title="Changed during work: ${esc(sc.map((q) => q.question).join(' · '))}">changed during work</span>`);
  if (bp != null && bp >= 80 && bp < 100) out.push(`<span class="xchip amber" title="Token budget: ${bp} % used">budget ${bp} %</span>`);
  return out.slice(0, 2).join('');
}

/** Cards that need the user: blocked (not waiting for another card), agent stopped, long in review, over budget. */
export function needsCards() {
  return state.tasks.filter((t) => !t.archived && inProject(t.project)).map((t) => {
    const bp = budgetPct(t);
    const cf = conflictsOf(t); if (cf.length) return [t, 'conflict', `File conflict: ${cf[0].path} also changed on ${cf[0].with}${cf[0].by ? ' by ' + cf[0].by : ''}${cf.length > 1 ? ` (+${cf.length - 1})` : ''}`];
    if (t.status === 'blocked' && !openDepsOf(t).length) return [t, 'blocked', t.note || 'Blocked'];
    if (t.status === 'in_progress' && t.agentAlive === false) return [t, 'stopped', `${workerOf(t) || 'The agent'} stopped`];
    if (t.status === 'review' && colAge(t).over) return [t, 'review', `In Review for ${durShort(colAge(t).age)}`];
    if (bp != null && bp >= 100 && t.status !== 'done') return [t, 'budget', `Budget reached (${bp} %)`];
    return null;
  }).filter(Boolean);
}

/** Test plan progress for a card: the newest round, from the draft while open, from the answer once sent. */
export function testsOf(t) {
  const plans = (state.questions || []).filter((q) => q.taskId === t.id && q.kind === 'TestPlan' && !q.hidden).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (!plans.length) return null;
  const q = plans[plans.length - 1]; let total = 0; (q.spec.sections || []).forEach((s) => (total += s.items.length));
  const c = q.answerContext || {};
  const passed = q.status === 'open' ? (qInput[q.id] ? qInput[q.id].passed.length : 0) : (c.passed || []).length;
  const open = q.status === 'open' ? 0 : q.dismissed ? 0 : total - passed;
  return { plans, q, total, passed, open, round: plans.length };
}

export function cardHtml(t) {
  const parent = t.parentId && taskById(t.parentId);
  const kids = kidsOf(t.id);
  const done = kids.filter((k) => k.status === 'done').length;
  const qs = openQuestions().filter((q) => q.taskId === t.id);
  const tk = tokTotal(t);
  const crit = checklist(t.description);
  const tst = testsOf(t);
  const working = t.status === 'in_progress' && workerOf(t) && t.agentAlive !== false;
  const who = namesOf(t);
  const rw = t.reworks || [];
  const prog = kids.length ? [done, kids.length, 'subtasks finished'] : crit.total ? [crit.done, crit.total, 'checklist items done'] : null;
  return `<article class="card${working ? ' working' : ''}${S.sel === t.id && S.side === 'detail' ? ' sel' : ''}" draggable="true" data-id="${esc(t.id)}" tabindex="0" aria-label="${esc(t.id + ' ' + t.title)}">
      <div class="top"><span class="id">${esc(t.id)}</span>
        ${S.project === '__all' && state.projects[t.project] ? `<span class="chip" title="${esc(t.project)}"><i style="background:${colorFor(t.project)}"></i>${esc(state.projects[t.project].name)}</span>` : ''}
        ${t.source === 'mirror' ? '<span class="chip" title="Mirrored from an agent\'s own task list">auto</span>' : ''}
        ${cardChips(t)}
        ${rw.length ? `<span class="rework" title="Reopened ${rw.length}× after ${rw[rw.length - 1].from === 'review' ? 'review' : 'being finished'}${rw[rw.length - 1].reason ? ': ' + esc(rw[rw.length - 1].reason) : ''}">↺ ${rw.length > 1 ? rw.length + '× ' : ''}rework</span>` : ''}
        <span class="tools"><button data-edit="${esc(t.id)}" title="Edit">✎</button><button class="${S.confirmDelete === t.id ? 'confirm' : ''}" data-del="${esc(t.id)}" title="Delete card">${S.confirmDelete === t.id ? 'delete?' : '✕'}</button></span></div>
      ${parent ? `<div class="par">↳ ${esc(parent.id)} ${esc(parent.title)}</div>` : ''}
      <h3>${esc(t.title)}</h3>
      ${t.status === 'blocked' && t.note ? `<div class="why">${esc(t.note)}</div>` : t.note && (t.status === 'in_progress' || t.status === 'review') ? `<div class="note">${esc(t.note)}</div>` : ''}
      ${qs.length ? `<button class="qs" data-openq="${esc(t.id)}">${qs.length === 1 ? (qs[0].kind === 'TestPlan' ? 'Test plan waits for you' : '1 question waits for you') : qs.length + ' questions wait for you'}</button>` : ''}
      ${prog ? `<div class="prog" title="${prog[0]} of ${prog[1]} ${prog[2]}"><span class="bar"><i style="width:${Math.round(prog[0] / prog[1] * 100)}%"></i></span><span>${prog[0]}/${prog[1]}</span></div>` : ''}
      <div class="ft">${who.length ? `${who.length > 1 ? avatarsStack(who, t.project) : `<span class="av">${avatar(who[0], t.project)}</span>`}<span class="nm" title="${esc(who.map(shownName).join(', '))}${userSet(t) ? ' · set by you' : ''}">${esc(shownName(who[0]))}${who.length > 1 ? ` +${who.length - 1}` : ''}${userSet(t) ? ' <span class="lockg" aria-label="set by you">🔒</span>' : ''}</span>` : '<span>Unassigned</span>'}
        <span class="rt">${tst ? `<span class="tchip" title="User tests, round ${tst.round}">tests ${tst.passed}/${tst.total}</span>` : ''}${t.status === 'in_progress' && workerOf(t) ? (t.agentAlive === false ? '<span class="live stop" title="The Claude session that worked on this card has ended. Start the card again or move it.">stopped</span>' : '<span class="live">working</span>') : t.status === 'review' ? '<span class="live rev" title="Implemented, waiting for or in review">in review</span>' : ''}
        ${tk ? `<span title="Tokens used on this card${t.usage && t.usage.subTokens ? ' (including subtasks)' : ''} · ≈ ${money(costTotal(t))} at API prices">${fmtTok(tk)} tok</span>` : ''}${t.tests ? `<span class="tmark ${t.tests.ok ? 'ok' : 'bad'}" title="Tests ${t.tests.ok ? 'passed' : 'failed'} at ${esc(time(Date.parse(t.tests.at)))}${t.tests.summary ? ': ' + esc(t.tests.summary) : ''} (${esc(t.tests.cmd)})">${t.tests.ok ? '✓' : '✗'}</span>` : ''}<span class="time${colAge(t).over ? ' over' : ''}" title="${esc(durShort(colAge(t).age))} in ${esc(STATUS[t.status].label)} (since ${esc(when(t.statusSince || t.updatedAt))})${colAge(t).over ? ' · longer than usual' : ''}">${esc(durShort(colAge(t).age))}</span></span></div>
    </article>`;
}

export const BOARD_COLS = COLUMNS.filter((c) => c.status !== 'done');

export function renderBoard() {
  const tasks = visibleTasks();
  for (const id of [...checked]) { const t = taskById(id); if (!t || t.status !== 'done' || t.archived) checked.delete(id); }
  const scroll = {}; document.querySelectorAll('#board .cards').forEach((el) => { scroll[el.parentElement.dataset.status] = el.scrollTop; });
  const addValue = $('#addIn') ? $('#addIn').value : ''; const addFocus = !!$('#addIn') && document.activeElement === $('#addIn');
  const lists = BOARD_COLS.map((c) => sortFor(c.status, tasks.filter((t) => t.status === c.status)));
  const max = Math.max(1, ...lists.map((l) => l.length));
  const wide = window.innerWidth > 1100; const narrow = window.innerWidth <= 700;
  if (!BOARD_COLS.some((c) => c.status === S.lane)) S.lane = 'in_progress';
  const shrink = (c, l) => !narrow && !l.length && !(c.status === 'todo' && S.adding);
  $('#board').style.gridTemplateColumns = wide ? BOARD_COLS.map((c, i) => (shrink(c, lists[i]) ? '46px' : 'minmax(0,1fr)')).join(' ') : '';
  $('#board').innerHTML = BOARD_COLS.map((c, i) => {
    const list = lists[i];
    return `<section class="col glass${shrink(c, list) ? ' empty' : ''}${S.lane === c.status ? ' show' : ''}" data-status="${c.status}" aria-label="${c.label}"><div class="colh"><h2>${c.label}</h2><span class="n">${list.length}</span><span class="meter"><i style="width:${list.length / max * 100}%"></i></span>${c.status === 'todo' ? '<button class="addb" id="addBtn" title="Add a card (N)" aria-label="Add a card">+</button>' : ''}</div>
        ${c.status === 'todo' && S.adding ? addRowHtml() : ''}
        <div class="cards">${list.length ? list.map(cardHtml).join('') : `<div class="empty">${c.status === 'blocked' ? 'Nothing blocked' : c.status === 'review' ? 'Nothing waits for review' : c.status === 'in_progress' ? 'Nobody is working on a card' : 'No cards'}</div>`}</div></section>`;
  }).join('');
  $('#lanes').innerHTML = BOARD_COLS.map((c, i) => `<button data-lane="${c.status}" class="${S.lane === c.status ? 'on' : ''}"><i style="background:var(${c.c})"></i>${c.label} ${lists[i].length}</button>`).join('');
  document.querySelectorAll('#board .cards').forEach((el) => { el.scrollTop = scroll[el.parentElement.dataset.status] || 0; });
  const ai = $('#addIn'); if (ai) { ai.value = addValue; if (!ai.disabled && (S.focusAdd || addFocus)) ai.focus(); }
  S.focusAdd = false;
  renderDock(sortFor('done', tasks.filter((t) => t.status === 'done')));
}

/** Finished cards: one line at the bottom, expandable into days. Drop a card here to finish it. */
export function renderDock(list) {
  const dock = $('#dock'); dock.classList.toggle('open', S.dock);
  $('#dockBtn').setAttribute('aria-expanded', String(S.dock)); $('#dockIco').setAttribute('d', S.dock ? 'm4.5 6.5 3.5 3.5 3.5-3.5' : 'm4.5 9.5 3.5-3.5 3.5 3.5');
  const day0 = new Date(); day0.setHours(0, 0, 0, 0); const D = 86400000; const t0 = day0.getTime();
  const at = (t) => Date.parse(t.finishedAt || t.updatedAt) || 0;
  $('#dockStat').textContent = `${list.filter((t) => at(t) >= t0).length} today · ${list.filter((t) => at(t) >= t0 - 6 * D).length} this week`;
  const mini = (t, box) => `<div class="mini${checked.has(t.id) ? ' checked' : ''}" draggable="true" data-id="${esc(t.id)}" title="${esc(t.id + ' ' + t.title)}${t.assignee ? ' · by ' + esc(shownName(workerOf(t) || t.assignee)) : ''} · ${esc(ago(t.finishedAt))}">${box ? `<input type="checkbox" data-check="${esc(t.id)}" ${checked.has(t.id) ? 'checked' : ''} title="Select for the archive">` : ''}${t.assignee ? `<span class="av">${avatar(t.assignee, t.project)}</span>` : ''}<span class="id">${esc(t.id)}</span><span class="t">${esc(t.title)}</span></div>`;
  $('#strip').innerHTML = list.length ? list.slice(0, 20).map((t) => mini(t, false)).join('') : '<span class="dk-empty">Drop a card here to finish it</span>';
  const groups = [['Today', (t) => at(t) >= t0], ['Yesterday', (t) => at(t) >= t0 - D && at(t) < t0], ['Earlier this week', (t) => at(t) >= t0 - 6 * D && at(t) < t0 - D], ['Older', (t) => at(t) < t0 - 6 * D]];
  $('#dockMore').innerHTML = list.length ? groups.map(([n, f]) => { const l = list.filter(f); return l.length ? `<div class="day"><h4>${n}<span>${l.length}</span></h4>${l.map((t) => mini(t, true)).join('')}</div>` : ''; }).join('') : '<div class="empty">Nothing finished yet. Drop a card on this bar to finish it.</div>';
  $('#daySum').hidden = !S.dock;
  const all = $('#dockAll'); all.hidden = !S.dock || !list.length; all.textContent = list.length && list.every((t) => checked.has(t.id)) ? 'None' : 'All';
  const arch = $('#dockArch'); arch.disabled = !list.length;
  $('#dockArchL').textContent = checked.size ? `Archive ${checked.size}` : S.confirmArch ? `Archive all ${list.length}?` : 'Archive';
  arch.classList.toggle('ok', !!checked.size || S.confirmArch);
  arch.title = checked.size ? 'Move the selected cards to the archive' : `Move all ${list.length} finished cards to the archive (click twice)`;
  const archN = state.tasks.filter((t) => t.archived).length;
  $('#archOpen').textContent = archN ? `Archived ${archN}` : 'Archive empty';
  renderDock.list = list;
}
