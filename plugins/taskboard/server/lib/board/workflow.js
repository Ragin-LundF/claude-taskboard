'use strict';
/**
 * Card status changes: work periods, rework, review rounds, parent roll-up,
 * project options, the gate before Review and plan approval.
 */

const { USER, workerName } = require('./assign');
const { checklistItems, tickOnFinish } = require('./checklist');
const { childrenOf, now } = require('./core');

const projOpt = (state, project, key, dflt) => { const v = (state.projects[project] || {})[key]; return v == null ? dflt : !!v; };

/** What keeps a card out of Review: open checklist items, a failed last test run, open findings. */
function gateMissing(t) {
  const miss = [];
  const open = checklistItems(t.description).map((x, i) => (x.done ? null : i + 1)).filter(Boolean);
  if (open.length) miss.push(`checklist ${open.join(', ')} open (tick met items with check)`);
  if (t.tests && t.tests.ok === false) miss.push('tests failed');
  const f = (t.findings || []).filter((x) => !x.fixed).map((x) => x.id);
  if (f.length) miss.push(`findings ${f.join(', ')} open`);
  return miss;
}

/** Plan approval answered: approve (accept, option "Approve", dismissed) or discard the still planned cards. */
function settlePlans(state) {
  let n = 0;
  for (const q of Object.values(state.questions || {})) {
    if (!q.planFor || q.planSettled || q.status !== 'answered') continue;
    q.planSettled = true; n++;
    const ok = q.dismissed || q.decision === 'accept' || (q.decision === 'option' && /approve/i.test(q.chosenOption || '')) || (q.decision === 'answer' && /^\s*(yes|ok|approve)/i.test(q.comment || ''));
    for (const id of q.planFor) {
      const t = state.tasks[id];
      if (!t || t.planned !== q.id) continue;
      if (ok) delete t.planned;
      else { for (const k of childrenOf(state, id)) delete state.tasks[k.id]; delete state.tasks[id]; }
    }
  }
  return n;
}

/**
 * Work periods on a card ({ pid, session, from, to }): which agent had it in progress and when.
 * Used to show "agent stopped" and to count the tokens spent on the card. Only agent ops pass `w`.
 */
function trackWork(t, w) {
  if (!w) return;
  t.work = Array.isArray(t.work) ? t.work : [];
  let open = t.work.length && !t.work[t.work.length - 1].to ? t.work[t.work.length - 1] : null;
  if (t.status === 'in_progress') {
    if (open && w.pid && open.pid && open.pid !== w.pid) { open.to = now(); open = null; }
    const nm = w.name || (t.assignee && t.assignee !== USER ? t.assignee : null);
    if (!open) t.work.push({ pid: w.pid, session: w.session, name: nm, from: now(), to: null });
    else { if (!open.pid && w.pid) open.pid = w.pid; if (!open.session && w.session) open.session = w.session; if (!open.name && nm) open.name = nm; }
    if (t.work.length > 40) t.work.splice(0, t.work.length - 40);
  } else if (open) open.to = now();
}

function setStatus(t, status, w, unchecked) {
  if (t.status !== status) {
    // back from Finished or Review means rework: count it and keep the reason (the card's note)
    if ((t.status === 'done' || t.status === 'review') && (status === 'in_progress' || status === 'todo' || status === 'blocked')) {
      t.reworks = Array.isArray(t.reworks) ? t.reworks : [];
      t.reworks.push({ at: now(), from: t.status, by: (w && w.pid) || (w && w.session) ? (w.name || workerName(t)) : null, reason: t.note || null });
      if (t.reworks.length > 20) t.reworks.splice(0, t.reworks.length - 20);
    }
    // an agent finishing a card meets its acceptance criteria (except the ones it names)
    if (status === 'done' && w && (w.pid || w.session)) tickOnFinish(t, unchecked);
    t.status = status;
    t.finishedAt = status === 'done' ? now() : null;
    t.updatedAt = now();
    t.statusSince = now();
    // entering review: remember the card's files, so the next review sees what changed since
    if (status === 'review') {
      t.reviews = Array.isArray(t.reviews) ? t.reviews : [];
      t.reviews.push({ at: now(), by: (w && w.name) || workerName(t), files: Object.fromEntries((t.files || []).map((f) => [f.path, f.hash])) });
      if (t.reviews.length > 10) t.reviews.splice(0, t.reviews.length - 10);
    }
  }
  trackWork(t, w);
}

/** Parent cards follow their children: all done → done, any progress → in progress. */
function rollup(state) {
  const parents = new Set(Object.values(state.tasks).filter((t) => t.parentId).map((t) => t.parentId));
  for (const pid of parents) {
    const p = state.tasks[pid];
    if (!p) continue;
    const kids = childrenOf(state, pid);
    if (!kids.length) continue;
    const allDone = kids.every((k) => k.status === 'done');
    const anyMoving = kids.some((k) => k.status === 'in_progress' || k.status === 'review' || k.status === 'done');
    if (allDone) { if (p.status !== 'done') tickOnFinish(p, null); setStatus(p, 'done'); }
    else if (p.status === 'done' || (p.status === 'todo' && anyMoving)) setStatus(p, 'in_progress');
  }
}

module.exports = { projOpt, gateMissing, settlePlans, trackWork, setStatus, rollup };
