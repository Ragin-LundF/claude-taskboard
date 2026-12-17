'use strict';
/**
 * Operations on cards: add, plan, split, start, update, finish, block, archive, remove, list.
 */

const { setAssignees, agentAssign, nameKey, workerName, who, fitsWorker, lockedByUser } = require('../assign');
const { brief, createTask, planNodes, askPlan, startCard } = require('../cards');
const { checklistItems, tickOnFinish, setChecks, matchItems } = require('../checklist');
const { resolveId, now, str, normStatus, childrenOf } = require('../core');
const { addFindings, reviewRound, setFixed } = require('../findings');
const { cleanSpec, cleanDeps, openDeps } = require('../links');
const { projOpt, gateMissing, setStatus } = require('../workflow');

const ops = {
  /** One-time fixes when a board starts: cards finished before 1.13 get their checklist ticked. */
  cleanup(state) {
    if (state.checklistTicked) return { __noChange: true };
    state.checklistTicked = true;
    for (const t of Object.values(state.tasks)) if (t.status === 'done' && checklistItems(t.description).some((x) => !x.done)) tickOnFinish(t, null);
    return { ok: true };
  },

  /** Tick or untick one checklist item by hand (from the board). */
  toggleCheck(state, a) {
    const t = state.tasks[resolveId(state, a.id)];
    const items = checklistItems(t.description);
    const i = Number(a.index);
    if (!items[i]) throw new Error('No such checklist item');
    t.description = setChecks(t.description, [i], a.done != null ? !!a.done : !items[i].done);
    t.updatedAt = now();
    return brief(t);
  },

  /** 1.21: the user sets who should do a card (board UI only). Empty list hands it back to the agents. */
  assign(state, a) {
    const t = state.tasks[resolveId(state, a.id)];
    const before = JSON.stringify([t.assignee, t.assignees || null, t.assignedBy || null]);
    setAssignees(t, a.assignees);
    if (JSON.stringify([t.assignee, t.assignees || null, t.assignedBy || null]) === before) return { __noChange: true, ...brief(t) };
    t.updatedAt = now();
    return brief(t);
  },

  add(state, a) {
    return brief(createTask(state, a));
  },

  plan(state, a) {
    const out = [];
    const parentId = a.parentId ? resolveId(state, a.parentId) : null;
    planNodes(state, a.tasks, { project: a.project, projectName: a.projectName, source: a.source || 'agent' }, parentId, out);
    const approval = out.length >= 2 ? askPlan(state, a, parentId ? state.tasks[parentId].project : a.project, out) : null;
    return { created: out, ...(approval ? { approval } : {}) };
  },

  split(state, a) {
    const id = resolveId(state, a.id);
    if (!Array.isArray(a.subtasks) || !a.subtasks.length) throw new Error('subtasks must be a non-empty array');
    const out = [];
    planNodes(state, a.subtasks, { project: state.tasks[id].project, source: a.source || 'agent' }, id, out);
    const approval = askPlan(state, a, state.tasks[id].project, out, id);
    return { parent: id, created: out, ...(approval ? { approval } : {}) };
  },

  update(state, a) {
    const t = state.tasks[resolveId(state, a.id)];
    if (a.title != null) t.title = str(a.title, 300).trim() || t.title;
    if (a.description != null) t.description = str(a.description);
    let assignKept = false;
    if (a.assignee !== undefined) {
      if (a.agentPid || a.session) assignKept = !agentAssign(t, a.assignee) && nameKey(a.assignee) !== nameKey(t.assignee);
      else setAssignees(t, str(a.assignee, 80).trim() ? [a.assignee] : []);
    }
    if (a.note !== undefined) t.note = str(a.note, 1000) || null;
    if (a.check != null || a.uncheck != null) {
      const items = checklistItems(t.description);
      if (a.check != null) t.description = setChecks(t.description, matchItems(items, a.check), true);
      if (a.uncheck != null) t.description = setChecks(t.description, matchItems(items, a.uncheck), false);
    }
    if (a.spec !== undefined) { const v = cleanSpec(a.spec, t.project); if (v) t.spec = v; else delete t.spec; }
    if (a.dependsOn !== undefined) { const d = cleanDeps(state, t, a.dependsOn); if (d) t.dependsOn = d; else delete t.dependsOn; }
    if (a.budget !== undefined) {
      const b = Math.round(Number(a.budget) || 0);
      if (b > 0) { t.budget = b; if (!((t.usage || {}).tokens >= b)) t.budgetWarned = false; } else { delete t.budget; delete t.budgetWarned; }
    }
    let addedFindings = [];
    if (a.findings != null) addedFindings = addFindings(t, a.findings, a.by || (a.agentPid ? 'agent' : 'user'), reviewRound(t));
    if (a.fixed != null) setFixed(t, a.fixed, a.by || (a.agentPid ? workerName(t) : 'user'), true);
    let gate = null;
    if (a.status != null) {
      const ns = normStatus(a.status);
      if (ns === 'review' && t.status !== 'review' && (a.agentPid || a.session) && projOpt(state, t.project, 'reviewGate', true)) { const miss = gateMissing(t); if (miss.length) gate = miss; }
      if (!gate) setStatus(t, ns, who(a), a.unchecked);
    }
    t.updatedAt = now();
    const ck = checklistItems(t.description);
    // test plans already sent for this card, so the next plan is named by its own round (not by review reworks)
    const testRounds = Object.values(state.questions || {}).filter((q) => q.taskId === t.id && q.kind === 'TestPlan' && !q.hidden).length;
    return { ...brief(t), project: t.project, reworks: (t.reworks || []).length, testRounds, addedFindings, ...(assignKept ? { assignKept: true } : {}), ...(gate ? { gate } : {}), openFindings: (t.findings || []).filter((f) => !f.fixed).length, checklist: ck.length ? { done: ck.filter((x) => x.done).length, total: ck.length } : undefined };
  },

  start(state, a) {
    const t = state.tasks[resolveId(state, a.id)];
    return startCard(state, t, a);
  },

  finish(state, a) {
    const t = state.tasks[resolveId(state, a.id)];
    const me = str(a.assignee, 80).trim() || workerName(t); // who finishes: read before the work period closes
    if (a.note !== undefined) t.note = str(a.note, 1000) || null;
    setStatus(t, 'done', who(a), a.unchecked);
    const ck = checklistItems(t.description);
    const out = { ...brief(t), project: t.project, reworks: (t.reworks || []).length, checklist: ck.length ? { done: ck.filter((x) => x.done).length, total: ck.length } : undefined };
    if (a.next) {
      // the next card to do in this project: board order (by number), no open dependencies, mine or unassigned first
      const n = (x) => Number(String(x.id).slice(2)) || 0;
      const cands = Object.values(state.tasks).filter((x) => x.project === t.project && x.status === 'todo' && !x.archived && !x.planned && !childrenOf(state, x.id).length && !openDeps(state, x).length).sort((x, y) => n(x) - n(y));
      // cards the user (or an agent) gave to this agent first, then unassigned ones; never other names' or the user's
      const next = cands.find((x) => fitsWorker(x, me) === 2) || cands.find((x) => fitsWorker(x, me) === 1) || null;
      out.next = next ? startCard(state, next, { ...a, assignee: me || undefined, note: undefined }) : null;
    }
    return out;
  },

  block(state, a) {
    const t = state.tasks[resolveId(state, a.id)];
    t.note = str(a.reason, 1000) || t.note;
    setStatus(t, 'blocked', who(a));
    return brief(t);
  },

  archive(state, a) {
    const ids = (a.ids || []).map((i) => resolveId(state, i));
    for (const id of ids) {
      state.tasks[id].archived = true;
      state.tasks[id].updatedAt = now();
      // archiving a parent archives its finished children too
      for (const k of childrenOf(state, id)) if (k.status === 'done') k.archived = true;
    }
    return { archived: ids };
  },

  unarchive(state, a) {
    const ids = (a.ids || []).map((i) => resolveId(state, i));
    for (const id of ids) { state.tasks[id].archived = false; state.tasks[id].updatedAt = now(); }
    return { restored: ids };
  },

  remove(state, a) {
    const id = resolveId(state, a.id);
    const kill = (tid) => { for (const k of childrenOf(state, tid)) kill(k.id); delete state.tasks[tid]; };
    kill(id);
    return { removed: id };
  },

  list(state, a) {
    let tasks = Object.values(state.tasks);
    if (a.project && !a.allProjects) tasks = tasks.filter((t) => t.project === a.project);
    if (!a.includeArchived) tasks = tasks.filter((t) => !t.archived);
    if (!a.includeFinished) tasks = tasks.filter((t) => t.status !== 'done');
    return {
      project: a.allProjects ? null : (state.projects[a.project] || {}).name || a.project,
      tasks: tasks.map((t) => ({
        id: t.id, title: t.title, status: t.status, assignee: t.assignee, parentId: t.parentId, assignees: lockedByUser(t) ? t.assignees : undefined,
        description: t.description || undefined, note: t.note || undefined, reworks: t.reworks && t.reworks.length ? t.reworks.length : undefined,
        project: a.allProjects ? (state.projects[t.project] || {}).name : undefined,
      })),
    };
  },
};

module.exports = ops;
