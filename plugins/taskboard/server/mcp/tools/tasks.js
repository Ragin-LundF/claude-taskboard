'use strict';
/**
 * Tools for cards: board_plan, board_add, board_split, board_start, board_finish, board_update.
 * Names, descriptions and schemas are what agents see: keep them short (every word costs tokens).
 */

const a2ui = require('../../lib/board/a2ui');
const { formatCreated, startText } = require('../format/tasks');
const { subtaskSchema, projectProp } = require('../schemas');

module.exports = ({ node, project, agent, withProject }) => [
  {
    name: 'board_plan',
    description: 'Create several (nested) tasks, e.g. an implementation plan.',
    inputSchema: {
      type: 'object',
      properties: { tasks: { type: 'array', items: subtaskSchema }, parentId: { type: 'string' }, project: projectProp },
      required: ['tasks'],
    },
    run: async (a) => formatCreated(await node.op('plan', agent({ ...withProject(a), askerPid: process.ppid }))),
  },
  {
    name: 'board_add',
    description: 'Add one task.',
    inputSchema: {
      type: 'object',
      properties: { ...subtaskSchema.properties, parentId: { type: 'string' }, project: projectProp },
      required: ['title'],
    },
    run: async (a) => { const t = await node.op('add', agent(withProject(a))); return `Created ${t.id}: ${t.title}`; },
  },
  {
    name: 'board_split',
    description: 'Split a task into subtasks; the parent finishes when all are done.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, subtasks: { type: 'array', items: subtaskSchema } }, required: ['id', 'subtasks'] },
    run: async (a) => formatCreated(await node.op('split', agent({ ...a, askerPid: process.ppid }))),
  },
  {
    name: 'board_start',
    description: 'Set a task in progress with its worker.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, assignee: { type: 'string' }, note: { type: 'string' } }, required: ['id', 'assignee'] },
    run: async (a) => startText(await node.op('start', agent(a))),
  },
  {
    name: 'board_finish',
    description: 'Mark a task finished. Ticks its checklist; list items not met in unchecked. next:true starts the next card.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, note: { type: 'string' }, next: { type: 'boolean' }, unchecked: { type: 'array', items: { type: ['string', 'number'] }, description: 'checklist items not met (number or text)' } }, required: ['id'] },
    run: async (a) => {
      const t = await node.op('finish', agent(a));
      const done = `${t.id} finished${t.checklist ? ` (checklist ${t.checklist.done}/${t.checklist.total})` : ''}`;
      if (!a.next) return done;
      return `${done}\n${t.next ? startText(t.next) : 'No card left in To do.'}`;
    },
  },
  {
    name: 'board_update',
    description: 'Change a task. Ready for review: status "review" (+ testPlan when the user should test). Review found issues: status "in_progress" + note. Blocker: "blocked" + note. check/uncheck tick checklist items.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' }, title: { type: 'string' }, description: { type: 'string' }, status: { type: 'string', enum: ['todo', 'in_progress', 'review', 'blocked', 'done'] }, assignee: { type: 'string' }, note: { type: 'string' }, check: { type: 'array', items: { type: ['string', 'number'] } }, uncheck: { type: 'array', items: { type: ['string', 'number'] } },
        testPlan: { type: 'object', description: 'what the user tests: {sections:[{title, items:[text or {label,hint}]}]}' },
        findings: { type: 'array', items: { type: 'object' }, description: '[{text,file,line,severity}]' },
        fixed: { type: 'array', items: { type: 'string' } },
        by: { type: 'string' }, spec: { type: 'string' }, dependsOn: { type: 'array', items: { type: 'string' } }, budget: { type: 'number' } },
      required: ['id'],
    },
    run: async (a) => {
      const { testPlan, ...rest } = a;
      let plan = null;
      if (testPlan) {
        // validate first, so a broken plan does not leave the card half-updated
        try { plan = a2ui.validateComponent({ component: 'TestPlan', question: testPlan.title || 'Please test', ...testPlan, title: undefined }); }
        catch (e) { throw new Error(`testPlan: ${e.message}`); }
      }
      const t = await node.op('update', agent(rest));
      let out = `${t.id} updated (${t.status}${t.assignee ? `, ${t.assignee}` : ''}${t.checklist ? `, checklist ${t.checklist.done}/${t.checklist.total}` : ''}${t.addedFindings && t.addedFindings.length ? `, findings ${t.addedFindings.join(', ')} added` : ''}${t.openFindings ? `, ${t.openFindings} open` : ''})${t.assignKept ? ' · assignee set by the user, not changed' : ''}`;
      if (t.gate) return `${out}\nNot moved to Review: ${t.gate.join('; ')}.${plan ? ' Test plan not sent.' : ''}`;
      if (plan) {
        const round = (t.testRounds != null ? t.testRounds : t.reworks || 0) + 1; // older board servers send no testRounds
        if (!testPlan.title) plan.spec.question = `Please test ${t.id}${round > 1 ? ` (round ${round})` : ''}: ${t.title}`;
        else if (round > 1) plan.spec.question += ` (round ${round})`;
        const r = await node.op('askComponent', { project: t.project || project.path, projectName: project.name, externalId: `TEST-${t.id}${round > 1 ? `-r${round - 1}` : ''}`, kind: 'TestPlan', spec: plan.spec, taskId: t.id, askedBy: testPlan.askedBy || t.assignee || null, askerPid: process.ppid });
        out += `\nTest plan ${r.id} ${r.status === 'answered' ? `already answered → ${r.answer}` : 'is on the board'}; the result arrives automatically.`;
      }
      return out;
    },
  },
];
