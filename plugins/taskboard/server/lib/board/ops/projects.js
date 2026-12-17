'use strict';
/**
 * Operations on projects: options, activity, removal.
 */

const ops = {
  /** Does this project have work on the board? (used by the question nudge) */
  projectActive(state, a) {
    const tasks = Object.values(state.tasks).filter((t) => t.project === a.project && !t.archived);
    return { active: tasks.some((t) => t.status !== 'done'), tasks: tasks.length };
  },

  /** 1.21: per-project switches set on the board: approvePlans (default off), reviewGate (default on). */
  setProjectOption(state, a) {
    const v = state.projects[a.project];
    if (!v) throw new Error('Project not found on the board');
    if (!['approvePlans', 'reviewGate'].includes(a.key)) throw new Error(`Unknown option ${a.key}`);
    v[a.key] = !!a.value;
    return { [a.key]: v[a.key] };
  },

  /**
   * Removes a project from the board: its cards (archived ones too), questions and waiting agents.
   * Only the board data is deleted, never files. `confirm` must repeat the project path, so a stray call can't remove anything.
   */
  removeProject(state, a) {
    const p = a.project;
    if (!p || !state.projects[p]) throw new Error('Project not found on the board');
    if (a.confirm !== p) throw new Error('Removing a project needs a confirmation');
    const ids = Object.values(state.tasks).filter((t) => t.project === p).map((t) => t.id);
    for (const id of ids) delete state.tasks[id];
    const qids = Object.values(state.questions || {}).filter((q) => q.project === p).map((q) => q.id);
    for (const id of qids) delete state.questions[id];
    for (const [k, w] of Object.entries(state.waiters || {})) if (w.project === p) delete state.waiters[k];
    for (const [k, n] of Object.entries(state.notes || {})) if (n.project === p) delete state.notes[k];
    const name = state.projects[p].name;
    delete state.projects[p];
    return { removed: p, name, tasks: ids.length, questions: qids.length };
  },
};

module.exports = ops;
