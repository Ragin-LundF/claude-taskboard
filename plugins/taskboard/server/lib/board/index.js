'use strict';
/**
 * Board state and all mutating operations. Only the leader process applies
 * operations; followers, hooks and the web UI send them to the leader via HTTP.
 *
 * Each operation lives with its domain in ops/; the helpers they share sit next to this file.
 */

const { emptyState, STATUSES } = require('./core');
const { effectiveLimits } = require('./limits');
const { normOption } = require('./answers');
const { decisionsMarkdown, releaseMarkdown } = require('./markdown');
const { settleAllDuplicates } = require('./questions');
const { settlePlans, rollup } = require('./workflow');

const ops = {
  ...require('./ops/limits'),
  ...require('./ops/questions'),
  ...require('./ops/answers'),
  ...require('./ops/delivery'),
  ...require('./ops/notes'),
  ...require('./ops/tasks'),
  ...require('./ops/projects'),
  ...require('./ops/reports'),
  ...require('./ops/trace'),
  ...require('./ops/review'),
  ...require('./ops/messages'),
  ...require('./ops/budgets'),
  ...require('./ops/mirror'),
};

const READ_ONLY = new Set(['releaseDraft', 'list', 'getQuestion', 'limitsGet', 'listQuestions', 'projectActive', 'pendingFor', 'waitSupportGet', 'pauseState', 'reviewInfo', 'decisions']);

function apply(state, op, args) {
  const fn = ops[op];
  if (!fn) throw new Error(`Unknown operation "${op}"`);
  if (!state.questions) { state.questions = {}; state.nextQid = 1; }
  const result = fn(state, args || {});
  const changed = !READ_ONLY.has(op) && !(result && result.__noChange);
  if (changed || op === 'cleanup') {
    const settled = settleAllDuplicates(state) + settlePlans(state);
    if (changed || settled) { rollup(state); state.rev++; }
    return { result, changed: changed || settled > 0 };
  }
  return { result, changed };
}

module.exports = { emptyState, apply, STATUSES, effectiveLimits, normOption, decisionsMarkdown, releaseMarkdown };
