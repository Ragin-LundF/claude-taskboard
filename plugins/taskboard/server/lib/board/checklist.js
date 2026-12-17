'use strict';
/**
 * Markdown checklists in card descriptions ("- [ ] item"), numbered from 1 in order.
 */

const CHECK_RE = /^(\s*[-*+]\s+\[)( |x|X)(\]\s+)(.*)$/;

function checklistItems(desc) {
  const out = [];
  String(desc || '').split('\n').forEach((line, i) => { const m = CHECK_RE.exec(line); if (m) out.push({ line: i, done: m[2] !== ' ', text: m[4].trim() }); });
  return out;
}

/** Which items a list of numbers (1-based) or texts (case-insensitive substring) points at. */
function matchItems(items, refs) {
  const hit = new Set();
  for (const r of Array.isArray(refs) ? refs : refs == null ? [] : [refs]) {
    const n = Number(r);
    if (Number.isInteger(n) && n >= 1 && n <= items.length && String(r).trim() === String(n)) { hit.add(n - 1); continue; }
    const t = String(r).toLowerCase().trim();
    if (!t) continue;
    const i = items.findIndex((it) => it.text.toLowerCase() === t);
    const j = i >= 0 ? i : items.findIndex((it) => it.text.toLowerCase().includes(t));
    if (j >= 0) hit.add(j);
  }
  return hit;
}

/** Returns the description with the given item indexes set to done / not done. */
function setChecks(desc, idx, done) {
  const lines = String(desc || '').split('\n');
  const items = checklistItems(desc);
  for (const k of idx) { const it = items[k]; if (!it) continue; lines[it.line] = lines[it.line].replace(CHECK_RE, (m0, a1, a2, a3, a4) => `${a1}${done ? 'x' : ' '}${a3}${a4}`); }
  return lines.join('\n');
}

/** On finish, every checklist item counts as done except the ones the agent names as not met. */
function tickOnFinish(t, unchecked) {
  const items = checklistItems(t.description);
  if (!items.length) return;
  const keepOpen = matchItems(items, unchecked);
  const all = new Set(items.map((_, i) => i));
  for (const k of keepOpen) all.delete(k);
  t.description = setChecks(setChecks(t.description, all, true), keepOpen, false);
}

module.exports = { CHECK_RE, checklistItems, matchItems, setChecks, tickOnFinish };
