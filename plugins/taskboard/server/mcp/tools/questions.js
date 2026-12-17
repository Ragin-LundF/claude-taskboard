'use strict';
/**
 * Tools for questions: board_ask, board_ask_many, board_ui (A2UI surfaces).
 * Names, descriptions and schemas are what agents see: keep them short (every word costs tokens).
 */

const a2ui = require('../../lib/board/a2ui');
const { optionSchema, projectProp } = require('../schemas');

module.exports = ({ node, send, withProject }) => [
  {
    name: 'board_ask',
    description: 'Ask the user one question on the board (Accept/Reject your recommendation, options, or text). Waits by default; late answers arrive automatically next turn. Several: board_ask_many.',
    inputSchema: {
      type: 'object',
      properties: {
        question: { type: 'string' },
        details: { type: 'string' },
        recommendation: { type: 'string' },
        externalId: { type: 'string', description: 'your id; same id updates' },
        options: optionSchema,
        taskId: { type: 'string' },
        askedBy: { type: 'string' },
        wait: { type: 'boolean', description: 'default true' },
        blocking: { type: 'boolean' },
        timeoutSeconds: { type: 'number', description: 'default 300, max 1800' },
        project: projectProp,
      },
      required: ['question'],
    },
    run: async (a, ctx) => {
      const q = await node.op('ask', { ...withProject(a), askerPid: process.ppid });
      if (q.existing && q.status === 'answered') return `${q.id}${q.externalId ? ` [${q.externalId}]` : ''} was already answered: ${q.answer}`;
      const head = `Question ${q.id} is on the taskboard (${node.url}).`;
      if (a.wait === false) return `${head} Answer will be delivered automatically; or call board_answers.`;
      const deadline = Date.now() + Math.min(Math.max(Number(a.timeoutSeconds) || 300, 5), 1800) * 1000;
      const started = Date.now();
      let lastProgress = started;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 1000));
        if (ctx.cancelled) return `${head} Waiting was cancelled.`;
        const cur = await node.op('getQuestion', { id: q.id });
        if (cur.status === 'answered') {
          await node.op('markDelivered', { id: q.id });
          return `${q.id}${cur.externalId ? ` [${cur.externalId}]` : ''} — user answer: ${cur.answer}`;
        }
        if (cur.later) {
          await node.op('markDelivered', { id: q.id }); // the parked notice is not sent again
          return `The user parked ${q.id} for later. Do not wait for it: continue with other work, or end your turn if nothing else is left. An answer reaches you automatically if the user gives one later.`;
        }
        if (ctx.progressToken != null && Date.now() - lastProgress > 10000) {
          lastProgress = Date.now();
          send({ jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken: ctx.progressToken, progress: Math.round((Date.now() - started) / 1000), message: 'waiting for the user on the taskboard' } });
        }
      }
      return `${head} No answer yet. Continue with other work if you can; the answer will be delivered automatically on your next turn, or call board_answers.`;
    },
  },
  {
    name: 'board_ask_many',
    description: 'Push several questions (e.g. from a questions file) without waiting. Same id = update, never duplicate; answered ones return their answer. Answers arrive automatically next turn.',
    inputSchema: {
      type: 'object',
      properties: {
        questions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              question: { type: 'string' },
              description: { type: 'string' },
              recommendation: { type: 'string' },
              options: optionSchema,
              taskId: { type: 'string' },
              blocking: { type: 'boolean' },
            },
          },
        },
        askedBy: { type: 'string' },
        project: projectProp,
      },
      required: ['questions'],
    },
    run: async (a) => {
      const r = await node.op('askMany', { ...withProject(a), askerPid: process.ppid });
      const lines = r.questions.map((q) => `${q.id}${q.externalId ? ` [${q.externalId}]` : ''}: ${q.status === 'answered' ? `already answered → ${q.answer}` : q.later ? 'parked for later by the user' : q.existing ? 'open (updated)' : 'open (new)'}`);
      return `On the taskboard (${node.url}):\n${lines.join('\n')}\nAnswers are delivered automatically on your next turn, or call board_answers. Update your questions file when they arrive.`;
    },
  },
  {
    name: 'board_ui',
    description: `Ask with A2UI v1.0 surfaces (catalog "${a2ui.CATALOG_ID}"; components and examples: taskboard skill). surfaceId = your question id; re-sending never duplicates.`,
    inputSchema: {
      type: 'object',
      properties: {
        messages: { type: 'array', items: { type: 'object' }, description: 'createSurface / updateComponents / deleteSurface' },
        askedBy: { type: 'string' },
        project: projectProp,
      },
      required: ['messages'],
    },
    run: async (a) => {
      let list;
      try {
        list = a2ui.messagesToOps(a.messages, { ...withProject(a), askedBy: a.askedBy, askerPid: process.ppid });
      } catch (e) {
        throw new Error(`${e.code || 'VALIDATION_FAILED'}: ${e.message}`);
      }
      const lines = [];
      for (const o of list) {
        const r = await node.op(o.op, o.args);
        if (o.op === 'deleteSurface') { lines.push(`${o.surfaceId}: withdrawn (${r.id})`); continue; }
        lines.push(`${o.surfaceId} → ${r.id} ${r.kind}: ${r.status === 'answered' ? `already answered → ${r.answer}` : r.existing ? 'open (updated)' : 'open (new)'}`);
      }
      return `${lines.join('\n')}\nBoard: ${node.url}. Answers arrive automatically after your next tool call.`;
    },
  },
];
