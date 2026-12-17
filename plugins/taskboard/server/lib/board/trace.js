'use strict';
/**
 * Files and test runs the hooks report for the card in progress, and file conflicts between agents.
 */

const { workerName, nameKey } = require('./assign');
const { now } = require('./core');
const { pushMessage } = require('./messages');

/** Hook reported edits: warn when another agent's card in progress changed the same file in the last hour. */
function checkConflicts(state, t, rels) {
  const since = Date.now() - 3600000;
  const me = workerName(t); const myPid = ((t.work || [])[(t.work || []).length - 1] || {}).pid;
  for (const o of Object.values(state.tasks)) {
    if (o === t || o.project !== t.project || o.status !== 'in_progress' || o.archived || !Array.isArray(o.files)) continue;
    const ow = (o.work || [])[(o.work || []).length - 1];
    if (!ow || ow.to) continue;
    const other = workerName(o);
    if ((ow.pid && myPid && ow.pid === myPid) || (other && me && nameKey(other) === nameKey(me))) continue; // the same agent
    for (const rel of rels) {
      const f = o.files.find((x) => x.path === rel && !x.root && Date.parse(x.at) >= since);
      if (!f) continue;
      t.conflicts = Array.isArray(t.conflicts) ? t.conflicts : [];
      if (t.conflicts.some((c) => c.path === rel && c.with === o.id)) continue;
      t.conflicts.push({ path: rel, with: o.id, by: other || null, at: now() });
      o.conflicts = Array.isArray(o.conflicts) ? o.conflicts : [];
      if (!o.conflicts.some((c) => c.path === rel && c.with === t.id)) o.conflicts.push({ path: rel, with: t.id, by: me || null, at: now() });
      if (t.conflicts.length > 20) t.conflicts.splice(0, t.conflicts.length - 20);
      if (o.conflicts.length > 20) o.conflicts.splice(0, o.conflicts.length - 20);
      pushMessage(state, { kind: 'conflict', project: t.project, to: me, taskId: t.id, text: `Heads-up: ${rel} is also being changed by ${other || 'another agent'} on ${o.id}. Agree on who changes it before you go on.` });
    }
  }
}

function relPath(project, file) {
  let f = String(file || '').replace(/\\/g, '/');
  const root = String(project || '').replace(/\\/g, '/').replace(/\/+$/, '');
  if (root && f.startsWith(root + '/')) f = f.slice(root.length + 1);
  else if (f.startsWith('/') || /^[a-z]:/i.test(f)) return null; // outside the project
  return f.split('/').includes('..') ? null : f.slice(0, 300);
}

/**
 * The cards a hook's file edit or test run belongs to. Real cards come first: the agent's own todo items
 * (mirrored cards) and parent cards are in progress too, and must not take the files from the card the
 * work is for, nor hide it when that card was started by another session (its process id then differs).
 */
function traceCards(state, a) {
  const pids = new Set((a.pids || []).map(Number).filter(Boolean));
  const all = Object.values(state.tasks);
  const parents = new Set(all.map((t) => t.parentId).filter(Boolean));
  const prog = all.filter((t) => t.project === a.project && t.status === 'in_progress' && !t.archived && !parents.has(t.id));
  const mine = (t) => { const w = (t.work || [])[(t.work || []).length - 1]; return w && !w.to && w.pid && pids.has(w.pid); };
  const real = prog.filter((t) => t.source !== 'mirror');
  const realMine = real.filter(mine);
  if (realMine.length) return realMine;
  if (real.length === 1) return real;
  if (real.length) return [];
  const mirrored = prog.filter(mine);
  return mirrored.length ? mirrored : prog.length === 1 ? prog : [];
}

module.exports = { checkConflicts, relPath, traceCards };
