'use strict';
/**
 * Operations: token budgets for cards and projects.
 */

const { workerName } = require('../assign');
const { pushMessage } = require('../messages');

const ops = {
  /**
   * Called by the board server when token usage changed: warn once per card at 100 % of its budget,
   * and once per day per project at 100 % of the project's daily budget. Warnings go to the agents as messages.
   */
  budgetCheck(state, a) {
    let changed = false;
    for (const c of a.cards || []) {
      const t = state.tasks[c.id];
      if (!t || !t.budget) continue;
      if (c.tokens >= t.budget && !t.budgetWarned && t.status !== 'done') {
        t.budgetWarned = true; changed = true;
        pushMessage(state, { kind: 'budget', project: t.project, to: workerName(t), taskId: t.id, text: `Token budget for ${t.id} reached (${Math.round(c.tokens / 1000)}k of ${Math.round(t.budget / 1000)}k). Finish the current step and ask the user before you continue.` });
      }
    }
    for (const p of a.projects || []) {
      const v = state.projects[p.project];
      if (!v || !v.budgetDaily || p.tokens < v.budgetDaily || v.budgetWarnedDay === a.day) continue;
      v.budgetWarnedDay = a.day; changed = true;
      const agents = [...new Set(Object.values(state.tasks).filter((t) => t.project === p.project && t.status === 'in_progress' && workerName(t)).map((t) => workerName(t)))];
      for (const to of agents.length ? agents : [null]) pushMessage(state, { kind: 'budget', project: p.project, to, text: `Daily token budget for ${v.name} reached (${Math.round(p.tokens / 1000)}k of ${Math.round(v.budgetDaily / 1000)}k). Finish the current step and ask the user before you continue.` });
    }
    return changed ? { warned: true } : { __noChange: true };
  },

  setProjectBudget(state, a) {
    if (!state.projects[a.project]) throw new Error('Project not found on the board');
    const b = Math.round(Number(a.budgetDaily) || 0);
    if (b > 0) state.projects[a.project].budgetDaily = b; else delete state.projects[a.project].budgetDaily;
    return { budgetDaily: state.projects[a.project].budgetDaily || null };
  },
};

module.exports = ops;
