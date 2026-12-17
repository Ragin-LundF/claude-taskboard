#!/usr/bin/env node
'use strict';
/**
 * Taskboard MCP server (stdio). Claude Code starts one per session and stops it
 * when the session ends; stdin closing is our signal to shut down.
 */
const readline = require('readline');
const { spawn } = require('child_process');
const { detectProject, PORT, HOME } = require('./lib/config');
const { BoardNode } = require('./lib/node');
const a2ui = require('./lib/a2ui');

const VERSION = '1.22.0';
const SUPPORTED_PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const project = detectProject(process.env.CLAUDE_PROJECT_DIR || process.cwd());
const node = new BoardNode();
refreshStatuslineBridge();
const ready = node.start().catch((e) => process.stderr.write(`[taskboard] start failed: ${e.message}\n`));

// ------------------------------------------------------------------ tools

const subtaskSchema = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    description: { type: 'string' },
    assignee: { type: 'string' },
    status: { type: 'string', enum: ['todo', 'in_progress', 'review', 'blocked', 'done'] },
    spec: { type: 'string' },
    dependsOn: { type: 'array', items: { type: 'string' } },
    subtasks: { type: 'array', items: { type: 'object' }, description: 'same shape' },
  },
  required: ['title'],
};

const projectProp = { type: 'string', description: 'Absolute path; default: current project' };
const optionSchema = {
  type: 'array',
  description: 'Buttons; type: accept=green, reject=red, neutral=blue',
  items: { type: 'object', properties: { label: { type: 'string' }, type: { type: 'string', enum: ['accept', 'reject', 'neutral'] }, recommended: { type: 'boolean' }, description: { type: 'string' } }, required: ['label'] },
};

const TOOLS = [
  {
    name: 'board_open',
    description: 'Start/find the board; returns URL and project.',
    inputSchema: { type: 'object', properties: { launchBrowser: { type: 'boolean' } } },
    run: async (a) => {
      await ready;
      if (node.role === 'conflict') throw new Error(node.conflict);
      if (a.launchBrowser) openBrowser(node.url);
      return `Taskboard: ${node.url}\nProject: ${project.name} (${project.path})\nThis session is the board ${node.role}.`;
    },
  },
  {
    name: 'board_list',
    description: 'List tasks (open by default). Check before adding to avoid duplicates.',
    inputSchema: { type: 'object', properties: { includeFinished: { type: 'boolean' }, allProjects: { type: 'boolean' }, project: projectProp } },
    run: async (a) => formatList(await node.op('list', { ...a, project: a.project || project.path })),
  },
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
  {
    name: 'board_review',
    description: 'Review info: spec, checklist, open findings, files changed since last review, tests.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    run: async (a) => reviewText(await node.op('reviewInfo', { id: a.id })),
  },
  {
    name: 'board_wait',
    description: 'Wait (no tokens) for answers to your open questions; returns when one arrives. Call once when nothing else is left, never in a loop. If it returns nothing, end your turn.',
    inputSchema: { type: 'object', properties: { timeoutMinutes: { type: 'number', description: 'default 25, max 55' }, askedBy: { type: 'string' } } },
    run: async (a, ctx) => boardWait(a, ctx),
  },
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
  {
    name: 'board_usage',
    description: 'Token usage and cost estimate (today, 5h block, 7/30 days).',
    inputSchema: { type: 'object', properties: {} },
    run: async () => {
      const u = await node.op('usage', {});
      return formatUsage({ ...(u || { pending: true }), limits: await node.op('limitsGet', {}) });
    },
  },
];

function money(v) { return `$${(v || 0).toFixed(v >= 100 ? 0 : 2)}`; }
function tok(v) { return v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${Math.round(v / 1e3)}k` : String(v || 0); }

function formatUsage(u) {
  const line = (label, x) => `${label}: ${money(x.cost)} · ${tok(x.tokens)} tokens (${tok(x.out)} output)`;
  const out = [];
  const lim = u.limits;
  const winTxt = (label, w) => {
    if (!w) return null;
    const reset = w.resetsAt && w.resetsAt <= Date.now();
    return `${label}: ${reset ? 0 : Math.round(w.used)}% used, ${reset ? 100 : Math.max(0, 100 - Math.round(w.used))}% left${w.resetsAt && !reset ? `, resets ${new Date(w.resetsAt).toLocaleString()}` : ''}`;
  };
  if (lim) {
    out.push(`Plan limits (via ${lim.source === 'api' ? 'usage API' : 'status line'}, ${new Date(lim.updatedAt).toLocaleTimeString()}):`);
    for (const l of [winTxt('5-hour window', lim.five_hour), winTxt('Weekly', lim.seven_day), winTxt('Spend limit', lim.spend_limit)]) if (l) out.push(`  ${l}`);
  } else {
    out.push('Plan limits: not available yet. Choose a source in the board\'s usage panel (status line via /taskboard-limits, or usage API).');
  }
  out.push('Token cost below is an API-equivalent estimate:');
  if (!u || u.pending) { out.push('Usage is still being read from the session logs; try again in a few seconds.'); return out.join('\n'); }
  if (!u.hasData) { out.push('No Claude Code session logs found.'); return out.join('\n'); }
  const all = u.scopes.__all;
  const mine = u.scopes[project.path];
  if (u.block) out.push(`Current 5h block: ${money(u.block.cost)}, ends ${new Date(u.block.end).toLocaleTimeString()}, burn ${money(u.block.burnPerHour)}/h`);
  out.push(line('All projects today', all.today), line('All projects 7 days', all.last7), line('All projects 30 days', all.last30));
  if (mine) out.push(line(`${project.name} today`, mine.today), line(`${project.name} 7 days`, mine.last7));
  return out.join('\n');
}

// ------------------------------------------------------------------ board_wait

let clientInfo = null;
let activeWait = null;
let lastTimeoutAt = 0;
let waitSeq = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CUT_WINDOW_MS = 5 * 60000; // apps cut long tool calls after fixed short times; later ends are the user stopping

async function recordCut(client, started) {
  const after = Date.now() - started;
  if (after >= CUT_WINDOW_MS) return null;
  return node.op('waitCut', { client, afterMs: after });
}

/** Identifies the host app, so a host that cuts long tool calls is remembered across sessions. */
function clientKey() {
  const host = process.env.ORCA_APP_VERSION ? 'orca' : (process.env.CLAUDE_CODE_ENTRYPOINT || 'unknown');
  return `${(clientInfo && clientInfo.name) || 'client'} · ${host}`;
}

async function boardWait(a, ctx) {
  const client = clientKey();
  const off = (sup) => `board_wait is turned off for this app (${client}) because it ended the last waits early (after ~${sup.lastCutAfterSec}s). Do not call board_wait again. End your turn now; answers reach you automatically on your next turn.`;
  let sup = await node.op('waitSupportGet', { client });
  if (sup && sup.disabled) return off(sup);
  const pausedNow = (await node.op('pauseState', { pids: [process.ppid], project: project.path })).paused;
  if (!pausedNow && Date.now() - lastTimeoutAt < 120000) return 'You already waited the full time without an answer. Do not wait again: end your turn now; answers reach you automatically on your next turn.';
  if (activeWait) {
    // the previous wait is still running: the app gave up on it without telling us
    activeWait.abandoned = true;
    sup = await recordCut(client, activeWait.started);
    if (sup && sup.disabled) return off(sup);
  }
  const pids = [process.ppid];
  // messages and pause: board_wait also waits while the user paused this agent, and returns for messages
  const takeAll = async () => {
    const r = await node.op('takeAnswers', { pids, project: project.path, withNotes: true });
    const parts = [];
    if (r.answers.length) parts.push(`The user answered on the taskboard:\n${r.answers.map((q) => `- ${q.id}${q.externalId ? ` [${q.externalId}]` : ''} "${q.question}" → ${q.answer}`).join('\n')}`);
    for (const m of r.messages || []) parts.push(m.text);
    return parts.join('\n');
  };
  let paused = (await node.op('pauseState', { pids, project: project.path })).paused;
  let pend = await node.op('pendingFor', { pids, project: project.path, withNotes: true });
  if (!paused && (pend.answered || pend.messages)) return `${await takeAll()}\nContinue the work.`;
  if (!pend.open && !paused) return 'You have no open questions on the board, so there is nothing to wait for. Continue the work or end your turn.';

  const minutes = Math.min(Math.max(Number(a.timeoutMinutes) || 25, process.env.TASKBOARD_TEST ? 0.02 : 1), 55);
  const me = { id: `W-${process.pid}-${++waitSeq}`, started: Date.now(), abandoned: false };
  activeWait = me;
  await node.op('waitStart', { id: me.id, pid: process.pid, askerPid: process.ppid, project: project.path, askedBy: a.askedBy, until: new Date(me.started + minutes * 60000).toISOString() });
  let lastProgress = Date.now();
  try {
    while (Date.now() - me.started < minutes * 60000) {
      await sleep(1500);
      if (me.abandoned) return 'This wait was replaced by a newer one.';
      if (ctx.cancelled) {
        if (Date.now() - me.started < minutes * 60000 * 0.9) await recordCut(client, me.started);
        return 'Waiting was cancelled.';
      }
      pend = await node.op('pendingFor', { pids, project: project.path, withNotes: true });
      const nowPaused = (await node.op('pauseState', { pids, project: project.path })).paused;
      if (paused && !nowPaused) {
        await node.op('waitOk', { client, afterMs: Date.now() - me.started });
        const more = (pend.answered || pend.messages) ? `\n${await takeAll()}` : '';
        return `Continue: the user resumed you.${more}\nContinue the work.`;
      }
      paused = nowPaused;
      if (!paused && (pend.answered || pend.messages)) {
        const text = await takeAll();
        await node.op('waitOk', { client, afterMs: Date.now() - me.started });
        return `${text}\nContinue the work.`;
      }
      if (!pend.open && !paused) return 'No open questions are left (they were answered and already delivered to you, or withdrawn). Continue the work.';
      if (ctx.progressToken != null && Date.now() - lastProgress > 15000) {
        lastProgress = Date.now();
        send({ jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken: ctx.progressToken, progress: Math.round((Date.now() - me.started) / 1000), message: 'waiting for the user on the taskboard' } });
      }
    }
    await node.op('waitOk', { client, afterMs: Date.now() - me.started });
    if (paused) return `Still paused by the user after ${minutes} min. Call board_wait again and do nothing else.`;
    lastTimeoutAt = Date.now();
    return `No answer within ${minutes} min. End your turn now and do not call board_wait again this turn; answers reach you automatically on your next turn.`;
  } finally {
    if (activeWait === me) activeWait = null;
    await node.op('waitEnd', { id: me.id }).catch(() => {});
  }
}

let agentPidCache = null;
/** The Claude process this MCP server belongs to (lets the board see when a card's agent stops). */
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

function agent(a) {
  if (agentPidCache == null) { try { agentPidCache = require('./lib/sessions').claudePid(process.ppid); } catch { agentPidCache = process.ppid; } }
  return { ...a, agentPid: agentPidCache };
}

function withProject(a) {
  if (a.project) return { ...a, projectName: undefined };
  return { ...a, project: project.path, projectName: project.name };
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

/** Keep the installed status line bridge (~/.claude/taskboard/statusline.js) in sync after plugin updates. */
function refreshStatuslineBridge() {
  try {
    const fs = require('fs');
    const path = require('path');
    const target = path.join(HOME, 'statusline.js');
    if (!fs.existsSync(target)) return;
    const src = path.join(__dirname, '..', 'scripts', 'statusline.js');
    if (fs.readFileSync(src, 'utf8') !== fs.readFileSync(target, 'utf8')) fs.copyFileSync(src, target);
  } catch { /* ignore */ }
}

function openBrowser(url) {
  const cmd = process.platform === 'darwin' ? ['open', [url]]
    : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
      : ['xdg-open', [url]];
  try { spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore' }).unref(); } catch { /* ignore */ }
}

// ------------------------------------------------------------------ JSON-RPC

const running = new Map();
function send(msg) { process.stdout.write(`${JSON.stringify(msg)}\n`); }

async function handle(msg) {
  const { id, method, params } = msg;
  const isRequest = id !== undefined && id !== null;
  try {
    let result;
    switch (method) {
      case 'initialize': {
        const requested = params && params.protocolVersion;
        clientInfo = (params && params.clientInfo) || null;
        result = {
          protocolVersion: SUPPORTED_PROTOCOLS.includes(requested) ? requested : SUPPORTED_PROTOCOLS[0],
          capabilities: { tools: {} },
          serverInfo: { name: 'taskboard', version: VERSION },
          instructions: `Kanban taskboard at http://localhost:${PORT}. Use the taskboard skill for the workflow.`,
        };
        break;
      }
      case 'ping': result = {}; break;
      case 'tools/list':
        result = { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) };
        break;
      case 'tools/call': {
        const tool = TOOLS.find((t) => t.name === params.name);
        if (!tool) throw Object.assign(new Error(`Unknown tool ${params.name}`), { code: -32602 });
        await ready;
        const ctx = { progressToken: params._meta && params._meta.progressToken, cancelled: false };
        running.set(id, ctx);
        try {
          const text = await tool.run(params.arguments || {}, ctx);
          result = { content: [{ type: 'text', text }] };
        } catch (e) {
          result = { content: [{ type: 'text', text: `Error: ${e.message}` }], isError: true };
        } finally {
          running.delete(id);
        }
        break;
      }
      case 'notifications/cancelled': {
        const ctx = params && running.get(params.requestId);
        if (ctx) ctx.cancelled = true;
        return;
      }
      default:
        if (!isRequest) return; // notifications (initialized, cancelled, …)
        throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 });
    }
    if (isRequest) send({ jsonrpc: '2.0', id, result });
  } catch (e) {
    if (isRequest) send({ jsonrpc: '2.0', id, error: { code: e.code || -32603, message: e.message } });
  }
}

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); return; }
  handle(msg);
});

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  if (activeWait) {
    // the session ended in the middle of a wait: the app gave up on the tool call
    await Promise.race([recordCut(clientKey(), activeWait.started).catch(() => {}), sleep(800)]);
  }
  const wasLeader = node.role === 'leader';
  node.shutdown();
  // keep the board alive for a while after the last session (no tokens involved); TASKBOARD_LINGER_MIN=0 turns it off
  if (wasLeader && Number(process.env.TASKBOARD_LINGER_MIN ?? 30) > 0) {
    try {
      spawn(process.execPath, [require('path').join(__dirname, 'keeper.js')], { detached: true, stdio: 'ignore', env: process.env }).unref();
    } catch { /* best effort */ }
  }
  process.exit(0);
}
rl.on('close', shutdown);
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
process.on('SIGHUP', shutdown);
