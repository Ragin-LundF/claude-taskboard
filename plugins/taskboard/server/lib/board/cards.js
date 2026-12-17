'use strict';
/**
 * Creating, planning and starting cards.
 */

const { who, lockedByUser, userOnly, agentAssign, setAssignees, fitsWorker, USER } = require('./assign');
const { checklistItems } = require('./checklist');
const { registerProject, str, resolveId, normStatus, now } = require('./core');
const { cleanSpec, cleanDeps, openDeps } = require('./links');
const ops = require('./ops/questions');
const { trackWork, projOpt, setStatus } = require('./workflow');

function createTask(state, a) {
  registerProject(state, a.project, a.projectName);
  const title = str(a.title, 300).trim();
  if (!title) throw new Error('title is required');
  let parentId = null;
  if (a.parentId) parentId = resolveId(state, a.parentId);
  const id = `T-${state.nextId++}`;
  const status = normStatus(a.status);
  const t = {
    id,
    project: parentId ? state.tasks[parentId].project : a.project,
    title,
    description: str(a.description),
    status,
    assignee: str(a.assignee, 80).trim() || null,
    parentId,
    note: str(a.note, 1000) || null,
    source: a.source || 'agent',
    externalKey: a.externalKey || null,
    archived: false,
    createdAt: now(),
    updatedAt: now(),
    finishedAt: status === 'done' ? now() : null,
  };
  state.tasks[id] = t;
  t.statusSince = t.createdAt;
  if (a.spec) t.spec = cleanSpec(a.spec, t.project);
  if (a.dependsOn) { const d = cleanDeps(state, t, a.dependsOn); if (d) t.dependsOn = d; }
  if (a.agentPid || a.session) trackWork(t, who(a));
  return t;
}

function brief(t) {
  return { id: t.id, title: t.title, status: t.status, assignee: t.assignee, parentId: t.parentId, ...(lockedByUser(t) ? { assignees: t.assignees.slice() } : {}) };
}

/** Plan approval (project option): the new cards wait as "planned" and the user gets one question. */
function askPlan(state, a, project, created, parentId) {
  if (!(a.agentPid || a.session) || !created.length || !projOpt(state, project, 'approvePlans', false)) return null;
  const ids = created.map((c) => c.id);
  const titles = created.slice(0, 8).map((c) => `- ${c.id} ${c.title}`).join('\n') + (created.length > 8 ? `\n- … ${created.length - 8} more` : '');
  const q = ops.ask(state, {
    project, question: `Approve the plan${parentId ? ` for ${parentId}` : ''}: ${ids[0]}${ids.length > 1 ? ` to ${ids[ids.length - 1]}` : ''} (${ids.length} card${ids.length > 1 ? 's' : ''})?`,
    details: `${titles}\n\nEdit or delete cards on the board first if you like. Reject discards the cards still planned; your comment goes to the agent.`,
    recommendation: 'Approve the plan', askedBy: str(a.askedBy || a.assignee, 80) || null, askerPid: Number(a.askerPid) || Number(a.agentPid) || null,
    taskId: parentId || null,
  });
  state.questions[q.id].planFor = ids;
  for (const id of ids) state.tasks[id].planned = q.id;
  return q.id;
}

/** Start a card and tell the agent what it needs: spec link, open dependencies, and where the last session stopped. */
function startCard(state, t, a) {
  const isAgent = !!(a.agentPid || a.session);
  if (isAgent && t.planned) throw new Error(`${t.id} waits for the user's plan approval (${t.planned}). Call board_wait for the answer.`);
  if (isAgent && userOnly(t)) throw new Error(`${t.id} is assigned to the user on the board. Leave it to them, or ask them to add you to the card.`);
  const hadWork = (t.work || []).length > 0;
  const prevNote = t.note;
  if (a.assignee) { if (isAgent) agentAssign(t, a.assignee); else setAssignees(t, [a.assignee]); }
  if (a.note !== undefined) t.note = str(a.note, 1000) || null;
  setStatus(t, 'in_progress', who(a));
  t.archived = false;
  const out = { ...brief(t), spec: t.spec || null, waitsFor: openDeps(state, t) };
  if (isAgent && lockedByUser(t) && a.assignee && fitsWorker(t, a.assignee) !== 2) out.userAssigned = t.assignees.map((n) => (n === USER ? 'the user' : n));
  if (hadWork) {
    const open = checklistItems(t.description).map((x, i) => (x.done ? null : i + 1)).filter(Boolean);
    const files = (t.files || []).slice(-10).map((f) => f.path.split('/').pop());
    out.handover = { note: prevNote || null, open, files, moreFiles: Math.max(0, (t.files || []).length - 10), findings: (t.findings || []).filter((f) => !f.fixed).map((f) => f.id) };
  }
  const ck = checklistItems(t.description);
  if (ck.length) out.checklist = { done: ck.filter((x) => x.done).length, total: ck.length };
  return out;
}

function planNodes(state, nodes, base, parentId, out) {
  if (!Array.isArray(nodes)) throw new Error('tasks must be an array');
  for (const n of nodes) {
    const t = createTask(state, { ...base, ...n, parentId, source: base.source });
    out.push(brief(t));
    if (Array.isArray(n.subtasks) && n.subtasks.length) planNodes(state, n.subtasks, base, t.id, out);
  }
}

module.exports = { createTask, brief, askPlan, startCard, planNodes };
