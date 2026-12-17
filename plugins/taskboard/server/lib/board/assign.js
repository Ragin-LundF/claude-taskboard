'use strict';
/**
 * Who works on a card: the agent doing the work, and the names the user assigned (1.21).
 */

const { str } = require('./core');

/** Who does the work: the Claude process (and, from hooks, the session id prefix). */
function who(a) {
  return { pid: Number(a.agentPid) || null, session: a.session ? String(a.session).slice(0, 80) : null, name: str(a.assignee, 80).trim() || null };
}

const USER = 'user';

const nameKey = (n) => String(n || '').toLowerCase().replace(/[\s_\-]+/g, '');

/** Names the user picked: trimmed, "you"/"me" become "user", no duplicates, at most 6. */
function cleanAssignees(list) {
  const out = []; const seen = new Set();
  for (const raw of Array.isArray(list) ? list : list == null ? [] : [list]) {
    let n = str(raw, 80).trim();
    if (!n) continue;
    if (['you', 'me', 'user', 'myself'].includes(n.toLowerCase())) n = USER;
    const k = nameKey(n);
    if (!k || seen.has(k)) continue;
    seen.add(k); out.push(n);
    if (out.length >= 6) break;
  }
  return out;
}

const lockedByUser = (t) => t.assignedBy === 'user' && Array.isArray(t.assignees) && t.assignees.length > 0;

const userOnly = (t) => lockedByUser(t) && t.assignees.every((n) => n === USER);

/** The agent working on the card right now (open work period), else the agent assignee. */
function workerName(t) {
  const w = (t.work || [])[(t.work || []).length - 1];
  if (w && !w.to && w.name) return w.name;
  return t.assignee && t.assignee !== USER ? t.assignee : null;
}

/** Sets the user's list (locks it) or clears it (empty list: back to the agents). */
function setAssignees(t, list) {
  const names = cleanAssignees(list);
  if (names.length) { t.assignees = names; t.assignee = names[0]; t.assignedBy = 'user'; }
  else { delete t.assignees; delete t.assignedBy; const w = t.status === 'in_progress' ? workerName(t) : null; t.assignee = w && w !== USER ? w : null; }
}

/** An agent sets the assignee: ignored while the user's list is in force. Returns false when ignored. */
function agentAssign(t, name) {
  if (lockedByUser(t)) return false;
  t.assignee = str(name, 80).trim() || null;
  return true;
}

/** Is the card free for this agent to take as its next card? 2 = assigned to it, 1 = unassigned, 0 = not for it. */
function fitsWorker(t, name) {
  const k = nameKey(name);
  const list = lockedByUser(t) ? t.assignees : t.assignee ? [t.assignee] : [];
  if (!list.length) return 1;
  return k && list.some((n) => n !== USER && nameKey(n) === k) ? 2 : 0;
}

module.exports = { who, USER, nameKey, cleanAssignees, lockedByUser, userOnly, workerName, setAssignees, agentAssign, fitsWorker };
