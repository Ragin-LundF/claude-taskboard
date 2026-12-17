'use strict';
/**
 * Questions on the board: duplicates, delivery, the short form agents receive.
 */

const a2ui = require('./a2ui');
const { normOption } = require('./answers');
const { now, str } = require('./core');

/** Question text for duplicate detection: case, punctuation and a leading "Q148:" style prefix ignored. */
function normQuestion(text) {
  return String(text || '').toLowerCase().replace(/^\s*\[?[a-z]{0,4}-?\d+\]?\s*[:.)-]\s*/, '').replace(/[^a-z0-9äöüß]+/g, ' ').trim();
}

/** Open questions that duplicate q (pushed again with q's board id or q's own id) get q's answer. */
function settleDuplicates(state, q) {
  const keys = new Set([q.id, (q.externalId || '').toUpperCase()].filter(Boolean));
  for (const d of Object.values(state.questions)) {
    if (d === q || d.status !== 'open' || d.project !== q.project) continue;
    if (!keys.has((d.externalId || '').toUpperCase())) continue;
    Object.assign(d, {
      status: 'answered', decision: q.decision, comment: `Same question as ${q.id}${q.comment ? ` — ${q.comment}` : ''}`,
      chosenOption: q.chosenOption || null, answer: q.answer, dismissed: !!q.dismissed,
      answeredAt: now(), delivered: true, deliveredAt: now(), duplicateOf: q.id,
    });
  }
}

/** Open duplicates of any answered question get its answer (returns how many were settled). */
function settleAllDuplicates(state) {
  let n = 0;
  // open copies of open questions (pushed again with the board id as own id): keep only the original
  for (const d of Object.values(state.questions)) {
    if (d.status !== 'open' || d.hidden || !d.externalId) continue;
    const orig = state.questions[(d.externalId || '').toUpperCase()];
    if (orig && orig !== d && orig.project === d.project && orig.status === 'open' && !orig.hidden) {
      d.hidden = true; d.duplicateOf = orig.id;
      if (d.askerPid) orig.askerPid = d.askerPid; // the answer goes to the session that asked last
      n++;
    }
  }
  for (const q of Object.values(state.questions)) {
    if (q.status !== 'answered' || q.duplicateOf) continue;
    const before = Object.values(state.questions).filter((d) => d.status === 'open').length;
    settleDuplicates(state, q);
    n += before - Object.values(state.questions).filter((d) => d.status === 'open').length;
  }
  return n;
}

function deliver(state, q) {
  if (q.status === 'answered' && !q.delivered) { q.delivered = true; q.deliveredAt = now(); }
  settleDuplicates(state, q);
}

function qBrief(q) {
  return {
    id: q.id, externalId: q.externalId || null, kind: a2ui.legacyKind(q), question: q.question, taskId: q.taskId, status: q.status,
    decision: q.decision || null, comment: q.comment || null, answer: q.answer, dismissed: !!q.dismissed, later: !!q.later,
  };
}

/** Legacy fields kept in sync with a component, so older plugin versions still show the question. */
function legacyFields(kind, spec) {
  return {
    question: spec.question,
    details: spec.details || null,
    recommendation: spec.recommendation || null,
    options: kind === 'Decision' ? (spec.options || []).map(normOption).filter(Boolean) : [],
  };
}

function findByExternal(state, project, externalId) {
  const up = String(externalId || '').toUpperCase();
  return Object.values(state.questions).find((q) => q.project === project && !q.hidden && ((q.externalId || '').toUpperCase() === up));
}

function questionFields(a) {
  return {
    question: str(a.question || a.description || a.title, 2000).trim(),
    details: str(a.details || (a.question && a.description && a.description !== a.question ? a.description : ''), 4000) || null,
    recommendation: str(a.recommendation, 2000).trim() || null,
    options: Array.isArray(a.options) ? a.options.map(normOption).filter(Boolean).slice(0, 10) : [],
    blocking: !!a.blocking,
  };
}

module.exports = { normQuestion, settleDuplicates, settleAllDuplicates, deliver, qBrief, legacyFields, findByExternal, questionFields };
