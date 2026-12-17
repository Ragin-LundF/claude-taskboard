'use strict';
/**
 * Operations: review info and findings.
 */

const { brief } = require('../cards');
const { checklistItems } = require('../checklist');
const { resolveId, now } = require('../core');
const { setFixed, changedSinceReview, scopeChanges } = require('../findings');
const { openDeps } = require('../links');

const ops = {
  /** User or agent ticks a finding as fixed (or not). */
  toggleFinding(state, a) {
    const t = state.tasks[resolveId(state, a.id)];
    const hit = setFixed(t, [a.finding], a.by || 'user', a.fixed !== false);
    if (!hit.length) throw new Error(`Finding ${a.finding} not found on ${t.id}`);
    t.updatedAt = now();
    return { id: t.id, finding: hit[0], fixed: a.fixed !== false };
  },

  /** Read-only: what a reviewer needs in one go. */
  reviewInfo(state, a) {
    const t = state.tasks[resolveId(state, a.id)];
    const ck = checklistItems(t.description);
    return { ...brief(t), spec: t.spec || null, checklist: ck.map((x, i) => ({ n: i + 1, done: x.done, text: x.text })), findings: (t.findings || []).filter((f) => !f.fixed), changed: changedSinceReview(t), round: (t.reviews || []).length, tests: t.tests || null,
      scope: scopeChanges(state, t).map((q) => ({ id: q.id, question: q.question, answer: q.answer })), waitsFor: openDeps(state, t) };
  },
};

module.exports = ops;
