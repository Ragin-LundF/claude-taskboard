'use strict';
/**
 * Review findings, review rounds and what changed since the last review.
 */

const { str, now } = require('./core');

const SEVERITIES = ['high', 'medium', 'low'];

function addFindings(t, list, by, round) {
  t.findings = Array.isArray(t.findings) ? t.findings : [];
  let n = t.findings.reduce((m, f) => Math.max(m, Number(String(f.id).slice(1)) || 0), 0);
  const added = [];
  for (const raw of (Array.isArray(list) ? list : [list]).slice(0, 30)) {
    const f = typeof raw === 'string' ? { text: raw } : raw || {};
    const text = str(f.text, 600).trim();
    if (!text) continue;
    const sev = String(f.severity || '').toLowerCase();
    const item = { id: `F${++n}`, text, file: str(f.file, 300).trim() || null, line: Number(f.line) || null, severity: SEVERITIES.includes(sev) ? sev : 'medium', by: str(by, 80) || null, at: now(), round: round || 1, fixed: false, fixedAt: null, fixedBy: null };
    t.findings.push(item); added.push(item.id);
  }
  if (t.findings.length > 100) t.findings.splice(0, t.findings.length - 100);
  return added;
}

function setFixed(t, ids, by, value = true) {
  const want = new Set((Array.isArray(ids) ? ids : [ids]).map((x) => String(x).trim().toUpperCase()));
  const hit = [];
  for (const f of t.findings || []) if (want.has(f.id)) { f.fixed = !!value; f.fixedAt = value ? now() : null; f.fixedBy = value ? str(by, 80) || null : null; hit.push(f.id); }
  return hit;
}

const reviewRound = (t) => (t.reviews || []).length || 1;

/** Files of the card changed since the last review round (all card files before the first review). */
function changedSinceReview(t) {
  const files = t.files || [];
  const list = t.reviews || [];
  // while in review, the newest snapshot is this round itself: compare with the round before
  const last = t.status === 'review' ? list[list.length - 2] : list[list.length - 1];
  if (!last) return { first: true, since: null, files: files.map((f) => f.path) };
  return { first: false, since: last.at, files: files.filter((f) => last.files[f.path] !== f.hash).map((f) => f.path) };
}

/** Questions linked to the card that were answered after its work began (and before it was finished). */
function scopeChanges(state, t) {
  const start = (t.work || [])[0] && (t.work || [])[0].from;
  if (!start) return [];
  return Object.values(state.questions || {}).filter((q) => q.taskId === t.id && q.answeredAt && q.answeredAt > start && (!t.finishedAt || q.answeredAt < t.finishedAt) && q.kind !== 'TestPlan' && !q.dismissed);
}

module.exports = { SEVERITIES, addFindings, setFixed, reviewRound, changedSinceReview, scopeChanges };
