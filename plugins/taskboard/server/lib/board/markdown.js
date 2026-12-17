'use strict';
/**
 * Markdown exports: release drafts and the decision log.
 */

const { checklistItems } = require('./checklist');

/** 1.21: a release as Markdown: changelog draft (card titles and results) and test plan draft (the cards' test plan checks). */
function releaseMarkdown(state, r) {
  const name = (state.projects[r.project] || {}).name || r.project;
  const cards = r.cards.map((id) => state.tasks[id]).filter(Boolean);
  const lines = ['<!-- taskboard release -->', `# ${name} ${r.version}`, '', `Draft from the taskboard, ${String(r.at).slice(0, 10)}. ${cards.length} card${cards.length === 1 ? '' : 's'}.`, '', '## Changelog', ''];
  for (const t of cards) lines.push(`- ${t.title}${t.note ? ` — ${String(t.note).replace(/\s+/g, ' ').slice(0, 200)}` : ''} (${t.id})`);
  lines.push('', '## Test plan', '');
  for (const t of cards) {
    const plans = Object.values(state.questions || {}).filter((q) => q.taskId === t.id && q.kind === 'TestPlan' && !q.hidden).sort((x, y) => String(x.createdAt).localeCompare(String(y.createdAt)));
    const last = plans[plans.length - 1];
    const items = [];
    if (last) (last.spec.sections || []).forEach((sec) => sec.items.forEach((it) => items.push(it.label)));
    else checklistItems(t.description).forEach((it) => items.push(it.text));
    if (!items.length) continue;
    lines.push(`### ${t.id} ${t.title}`, '', ...items.map((x) => `- [ ] ${x}`), '');
  }
  return lines.join('\n');
}

/** Decision log of a project as Markdown (also written to DECISIONS.md on request). */
function decisionsMarkdown(state, project) {
  const qs = Object.values(state.questions || {}).filter((q) => q.project === project && q.status === 'answered' && !q.hidden && q.kind !== 'TestPlan')
    .sort((a, b) => String(b.answeredAt).localeCompare(String(a.answeredAt)));
  const name = (state.projects[project] || {}).name || project;
  const lines = ['<!-- taskboard decisions -->', `# Decisions: ${name}`, '', `Answered questions from the Taskboard, newest first (${qs.length}).`, ''];
  for (const q of qs) {
    const t = q.taskId && state.tasks[q.taskId];
    lines.push(`## ${q.question.replace(/\n/g, ' ')}`, '', `- **Answer:** ${String(q.answer || '').replace(/\n/g, ' ')}`, `- **Asked by:** ${q.askedBy || 'agent'}${t ? ` · **Card:** ${t.id} ${t.title}` : ''}`, `- **Date:** ${String(q.answeredAt).slice(0, 16).replace('T', ' ')}`, '');
  }
  return lines.join('\n');
}

module.exports = { releaseMarkdown, decisionsMarkdown };
