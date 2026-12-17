'use strict';
/**
 * Tool: board_answers.
 * Names, descriptions and schemas are what agents see: keep them short (every word costs tokens).
 */

module.exports = ({ node, project, agent }) => [
  {
    name: 'board_answers',
    description: 'Answers not yet received. ids: status/answer of specific questions (board or own ids), also if delivered before. Normally not needed: answers arrive automatically. close: only when the user tells you to answer or run tests yourself.',
    inputSchema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } }, includeOpen: { type: 'boolean' }, format: { type: 'string', enum: ['text', 'a2ui'] },
      close: { type: 'array', items: { type: 'object' }, description: '[{id, answer}] or test plans [{id, passed:["1.1"] or "all", comment}]' }, by: { type: 'string' } } },
    run: async (a) => {
      if (Array.isArray(a.close) && a.close.length) {
        const r = await node.op('agentAnswer', agent({ items: a.close, by: a.by, project: project.path, pids: [process.ppid] }));
        return r.closed.map((c) => (c.error ? `${c.id}: ${c.error}` : `${c.id} closed → ${c.answer}`)).join('\n');
      }
      if (a.format === 'a2ui') {
        const r = await node.op('a2uiActions', { ids: a.ids, project: project.path });
        return r.messages.length ? r.messages.map((m) => JSON.stringify(m)).join('\n') : 'No answered questions.';
      }
      if (Array.isArray(a.ids) && a.ids.length) {
        const r = await node.op('questionStatus', { ids: a.ids, project: project.path });
        return r.questions.map((q) => (q.missing ? `${q.id}: not found on the board`
          : `${q.id}${q.externalId ? ` [${q.externalId}]` : ''} "${q.question}"${q.items ? `\n${q.items.join('\n')}` : ''}\n→ ${q.status === 'open' ? (q.later ? 'parked for later by the user' : 'still open (no answer yet)') : q.answer}`)).join('\n\n');
      }
      const r = await node.op('takeAnswers', { pids: [process.ppid], project: project.path });
      const out = r.answers.length
        ? r.answers.map((q) => `${q.id}${q.externalId ? ` [${q.externalId}]` : ''} "${q.question}"\n→ ${q.answer}`).join('\n\n')
        : 'No new answers.';
      if (!a.includeOpen) return out;
      const l = await node.op('listQuestions', { project: project.path });
      const open = l.questions.filter((q) => q.status === 'open' && !q.later);
      return `${out}\n\nStill open (${open.length}):${open.length ? `\n${open.map((q) => `${q.id}${q.externalId ? ` [${q.externalId}]` : ''}: ${q.question}`).join('\n')}` : ' none'}`;
    },
  },
];
