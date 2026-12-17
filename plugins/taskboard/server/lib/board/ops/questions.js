'use strict';
/**
 * Operations: agents ask questions (also A2UI components) and read their status.
 */

const a2ui = require('../a2ui');
const { registerProject, resolveId, str, now, resolveQid } = require('../core');
const { dropLaterNotice } = require('../messages');
const { questionFields, qBrief, deliver, normQuestion, legacyFields, findByExternal } = require('../questions');

const ops = {
  ask(state, a) {
    registerProject(state, a.project, a.projectName);
    const f = questionFields(a);
    if (!f.question) throw new Error('question (or description) is required');
    const taskId = a.taskId ? resolveId(state, a.taskId) : null;
    const project = taskId ? state.tasks[taskId].project : a.project;
    const externalId = str(a.externalId, 80).trim() || null;
    if (externalId) {
      // same id pushed again (e.g. from a questions file): update an open question, never duplicate
      const up = externalId.toUpperCase();
      const existing = Object.values(state.questions).find((q) => q.project === project && !q.hidden && ((q.externalId || '').toUpperCase() === up || q.id === up));
      if (existing) {
        if (existing.status === 'open') {
          Object.assign(existing, f, { taskId: taskId || existing.taskId, askerPid: Number(a.askerPid) || existing.askerPid });
          return { ...qBrief(existing), existing: true };
        }
        deliver(state, existing); // the agent receives the answer right here
        return { ...qBrief(existing), existing: true };
      }
    }
    // same question text in the same project (re-asked without an id, e.g. after a restart): reuse it
    const norm = normQuestion(f.question);
    if (norm.length >= 8) {
      const same = Object.values(state.questions).find((q) => q.project === project && !q.hidden && normQuestion(q.question) === norm);
      if (same) {
        if (same.status === 'open') { Object.assign(same, { ...f, question: same.question }, { askerPid: Number(a.askerPid) || same.askerPid }); if (externalId && !same.externalId) same.externalId = externalId; }
        else deliver(state, same);
        return { ...qBrief(same), existing: true };
      }
    }
    const id = `Q-${state.nextQid++}`;
    state.questions[id] = {
      id, externalId, project, taskId, ...f,
      askedBy: str(a.askedBy, 80).trim() || null, askerPid: Number(a.askerPid) || null,
      status: 'open', decision: null, comment: null, answer: null, dismissed: false, delivered: false, hidden: false,
      createdAt: now(), answeredAt: null, deliveredAt: null,
    };
    return qBrief(state.questions[id]);
  },

  /** A2UI createSurface with a taskboard catalog component (validated in a2ui.js). */
  askComponent(state, a) {
    const r = ops.ask(state, { ...a, ...legacyFields(a.kind, a.spec), options: a.kind === 'Decision' ? a.spec.options : [] });
    const q = state.questions[r.id];
    if (q.status === 'open') { q.kind = a.kind; q.spec = a.spec; Object.assign(q, legacyFields(a.kind, a.spec)); }
    return { ...qBrief(q), existing: !!r.existing };
  },

  /** A2UI updateComponents: change an open question. */
  updateComponent(state, a) {
    const q = findByExternal(state, a.project, a.externalId);
    if (!q) throw new Error(`surface "${a.externalId}" not found`);
    if (q.status !== 'open') return { ...qBrief(q), existing: true };
    Object.assign(q, { kind: a.kind, spec: a.spec }, legacyFields(a.kind, a.spec));
    return { ...qBrief(q), existing: true };
  },

  /** A2UI deleteSurface: the agent withdraws a question. */
  deleteSurface(state, a) {
    const q = findByExternal(state, a.project, a.externalId);
    if (!q) throw new Error(`surface "${a.externalId}" not found`);
    q.hidden = true;
    dropLaterNotice(state, q.id);
    return { id: q.id, deleted: true };
  },

  askMany(state, a) {
    if (!Array.isArray(a.questions) || !a.questions.length) throw new Error('questions must be a non-empty array');
    const out = [];
    for (const q of a.questions.slice(0, 50)) {
      out.push(ops.ask(state, { ...q, externalId: q.externalId || q.id, project: a.project, projectName: a.projectName, askedBy: q.askedBy || a.askedBy, askerPid: a.askerPid }));
    }
    return { questions: out };
  },

  /** Status and answers of specific questions (board ids like Q-3 or the agent's own ids), delivered before or not. */
  questionStatus(state, a) {
    const want = (a.ids || []).map((x) => String(x).trim().toUpperCase()).filter(Boolean);
    const out = [];
    for (const w of want) {
      const q = state.questions[w] || state.questions[/^\d+$/.test(w) ? `Q-${w}` : '']
        || Object.values(state.questions).find((x) => (x.externalId || '').toUpperCase() === w && (!a.project || x.project === a.project))
        || Object.values(state.questions).find((x) => (x.externalId || '').toUpperCase() === w);
      if (!q) { out.push({ id: w, missing: true }); continue; }
      deliver(state, q);
      const b = qBrief(q);
      if (q.kind === 'TestPlan') b.items = []; // 1.21: numbered checks, for an agent that runs the test itself
      if (q.kind === 'TestPlan') (q.spec.sections || []).forEach((sec, i) => sec.items.forEach((x, j) => b.items.push(`${i + 1}.${j + 1} ${x.label}`)));
      out.push(b);
    }
    return { questions: out };
  },

  /** A2UI action messages for answered questions (by board or own ids, or all undelivered of a project). */
  a2uiActions(state, a) {
    const ids = (a.ids || []).map((x) => String(x).toUpperCase());
    const out = [];
    for (const q of Object.values(state.questions)) {
      if (q.status !== 'answered' || (a.project && q.project !== a.project)) continue;
      if (ids.length ? !(ids.includes(q.id) || ids.includes((q.externalId || '').toUpperCase())) : q.delivered) continue;
      deliver(state, q);
      out.push(a2ui.actionMessage(q));
    }
    return { messages: out };
  },

  /** Open and answered questions of a project (for syncing a local questions file). */
  listQuestions(state, a) {
    return { questions: Object.values(state.questions).filter((q) => !a.project || q.project === a.project).map(qBrief) };
  },

  getQuestion(state, a) {
    return qBrief(state.questions[resolveQid(state, a.id)]);
  },
};

module.exports = ops;
