'use strict';
/**
 * Short texts the card tools return to the agent.
 */

/** One line for a started card, plus spec, open dependencies and where the last session stopped. */
function startText(t) {
  const lines = [`${t.id} in progress (${(t.assignees || [t.assignee || 'unassigned']).join(', ')}): ${t.title}${t.checklist ? ` · checklist ${t.checklist.done}/${t.checklist.total}` : ''}${t.spec ? ` · spec ${t.spec}` : ''}`];
  if (t.waitsFor && t.waitsFor.length) lines.push(`Note: waits for ${t.waitsFor.join(', ')} (open)`);
  if (t.userAssigned) lines.push(`Note: the user assigned this card to ${t.userAssigned.join(', ')}.`);
  const h = t.handover;
  if (h) {
    if (h.note) lines.push(`Last note: ${h.note}`);
    if (h.open.length) lines.push(`Open: ${h.open.join(', ')} (checklist)`);
    if (h.files.length) lines.push(`Files: ${h.files.join(', ')}${h.moreFiles ? ` (+${h.moreFiles})` : ''}`);
    if (h.findings.length) lines.push(`Findings open: ${h.findings.join(', ')}`);
  }
  return lines.join('\n');
}

function reviewText(r) {
  const out = [`${r.id} ${r.title} (${r.status}${r.assignee ? `, ${r.assignee}` : ''})${r.spec ? ` · spec ${r.spec}` : ''}`];
  if (r.checklist.length) out.push(`Checklist: ${r.checklist.map((c) => `${c.n}${c.done ? '✓' : '·'} ${c.text}`).join('; ')}`);
  if (r.findings.length) out.push(`Open findings: ${r.findings.map((f) => `${f.id} [${f.severity}] ${f.text}${f.file ? ` (${f.file}${f.line ? ':' + f.line : ''})` : ''}`).join('; ')}`);
  out.push(r.changed.first ? `Files (first review): ${r.changed.files.join(', ') || 'none recorded'}` : `Changed since the last review: ${r.changed.files.join(', ') || 'nothing recorded'}`);
  if (r.tests) out.push(`Tests: ${r.tests.ok ? 'passed' : 'FAILED'}${r.tests.summary ? ` (${r.tests.summary})` : ''} · ${r.tests.cmd}`);
  if (r.scope.length) out.push(`Changed during work: ${r.scope.map((q) => `${q.id} "${q.question}" → ${q.answer}`).join('; ')}`);
  if (r.waitsFor.length) out.push(`Waits for: ${r.waitsFor.join(', ')}`);
  return out.join('\n');
}

function formatCreated(r) {
  const lines = r.created.map((t) => `${t.id}${t.parentId ? ` (under ${t.parentId})` : ''}: ${t.title}`);
  return `Created ${r.created.length} task(s):\n${lines.join('\n')}${r.approval ? `\nPlan waits for the user's approval (${r.approval}). Call board_wait; don't start these cards before.` : ''}`;
}

function formatList(r) {
  if (!r.tasks.length) return `No matching tasks${r.project ? ` for ${r.project}` : ''}.`;
  const order = { in_progress: 0, review: 1, blocked: 2, todo: 3, done: 4 };
  const tasks = [...r.tasks].sort((x, y) => order[x.status] - order[y.status] || Number(x.id.slice(2)) - Number(y.id.slice(2)));
  const lines = tasks.map((t) => {
    const bits = [`[${t.status}]`, t.id];
    if (t.parentId) bits.push(`(sub of ${t.parentId})`);
    bits.push(t.title);
    const who = (t.assignees || (t.assignee ? [t.assignee] : [])).map((n) => (n === 'user' ? 'the user' : n));
    if (who.length) bits.push(`— ${who.join(', ')}`);
    if (t.project) bits.push(`{${t.project}}`);
    let s = bits.join(' ');
    if (t.reworks) s += ` (rework ${t.reworks})`;
    if (t.note) s += `\n    note: ${t.note}`;
    return s;
  });
  return `${r.project ? `Project ${r.project}\n` : ''}${lines.join('\n')}`;
}

module.exports = { startText, reviewText, formatCreated, formatList };
