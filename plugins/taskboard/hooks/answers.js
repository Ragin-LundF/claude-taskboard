#!/usr/bin/env node
'use strict';
/**
 * Stop / UserPromptSubmit / PostToolUse hook.
 *  PostToolUse runs after every tool call but is guarded in hooks.json by a file test, so this
 *  script only starts while answered questions are waiting (the leader keeps .answers-ready).
 *  1. Delivers answers the user gave on the taskboard to the session that asked (matched by the
 *     Claude Code process id, falling back to the project).
 *     - Stop: the agent continues with the answers instead of stopping.
 *     - UserPromptSubmit: answers are added as context to the user's next prompt.
 *     Notes the user left for the project (1.20) arrive only on Stop and UserPromptSubmit.
 *  2. Question nudge (Stop only): if the turn ends with questions for the user, the project has
 *     open work on the board and none of them were pushed, the agent is sent back ONCE to push
 *     them with board_ask_many. Disable with TASKBOARD_QUESTION_NUDGE=0.
 *  3. Chat (1.23): Stop and UserPromptSubmit tell the board the agent's state (same request as 1).
 *     On Stop, only while the board has this session's chat window open, the hook waits for the
 *     user's reply (at most TASKBOARD_CHAT_HOLD_SEC, default 300 s) and passes it in as the next
 *     instruction. Closing the window or "Release" ends the wait at once. Without an open chat
 *     window it asks once and exits.
 */
const path = require('path');
const { detectProject } = require(path.join(__dirname, '..', 'server', 'lib', 'config'));
const { request } = require(path.join(__dirname, '..', 'server', 'lib', 'node', 'client'));
const { ancestorPids } = require('./lib/pids');
const { unpushedQuestions } = require('./lib/transcript');

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { raw += c; });
process.stdin.on('end', () => { main().catch(() => {}).finally(() => process.exit(0)); });
let killer = setTimeout(() => process.exit(0), 4500);
killer.unref();

async function op(name, args) {
  const r = await request('POST', '/api/op', { op: name, args }, 1500);
  return r.json && r.json.result;
}

// ------------------------------------------------------------------ main

async function main() {
  const input = JSON.parse(raw || '{}');
  const event = input.hook_event_name;
  const proj = detectProject(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());

  const pids = ancestorPids();
  let cpid = null;
  try { const sessions = require(path.join(__dirname, '..', 'server', 'lib', 'agents', 'sessions')); cpid = sessions.claudePid(); sessions.register(input.session_id, cpid, input.cwd); } catch {}
  // notes from the user only at natural points (end of a turn, the next prompt), never after a single tool call
  const withNotes = event === 'Stop' || event === 'UserPromptSubmit';
  let presence = null;
  if (event === 'Stop' || event === 'UserPromptSubmit') { try { presence = { ...require(path.join(__dirname, '..', 'server', 'lib', 'agents')).claude.hookEvent(input), pid: cpid }; } catch {} }
  const res = await op('takeAnswers', { pids, session: input.session_id || null, project: proj.path, agentType: input.agent_type || input.subagent_type || null, withNotes, ...(presence ? { presence } : {}) });
  const answers = (res && res.answers) || [];
  const messages = (res && res.messages) || [];
  if (answers.length || messages.length) {
    // messages, pause notices and budget warnings from the user arrive the same way as answers
    const parts = [];
    if (answers.length) parts.push(`The user answered on the taskboard:\n${answers.map((q) => `- ${q.id}${q.externalId ? ` [${q.externalId}]` : ''} "${q.question}" → ${q.answer}`).join('\n')}\nIf these questions come from a file, record the decisions there.`);
    for (const m of messages) parts.push(m.text);
    const text = parts.join('\n');
    if (event === 'Stop' || event === 'SubagentStop') {
      process.stdout.write(JSON.stringify({ decision: 'block', reason: `${text}\n${answers.length ? 'Continue the work using these answers.' : 'Act on this, then continue.'}` }));
    } else if (event === 'UserPromptSubmit' || event === 'PostToolUse') {
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: `${text}\n${answers.length ? 'Take these answers into account in your next steps.' : 'Take this into account in your next steps.'}` } }));
    }
    return;
  }

  if (event !== 'Stop') return;
  if (!input.stop_hook_active && process.env.TASKBOARD_QUESTION_NUDGE !== '0' && await nudge(input, proj)) return;
  await holdForChat(input, proj, cpid);
}

/** 1.23: the chat window for this session is open on the board: wait for the user's reply there. */
async function holdForChat(input, proj, cpid) {
  if (!input.session_id) return;
  const base = { session: input.session_id, cwd: input.cwd || proj.path, transcript: input.transcript_path || null };
  let r = await op('chatHold', { ...base, first: true, pid: cpid });
  if (!r || r.go !== 'wait') return;
  clearTimeout(killer);
  killer = setTimeout(() => process.exit(0), (Number(r.sec) || 300) * 1000 + 8000);
  killer.unref();
  for (;;) {
    await new Promise((ok) => setTimeout(ok, 1000));
    try { r = await op('chatHold', base); } catch { return; }
    if (!r || r.go === 'end') return;
    if (r.go === 'text') {
      process.stdout.write(JSON.stringify({ decision: 'block', reason: `The user replied in the taskboard chat:\n${r.text}\nTreat this as the user's next message.` }));
      return;
    }
  }
}

/** Questions at the end of the turn that are not on the board yet: send the agent back once to push them. */
async function nudge(input, proj) {
  const questions = unpushedQuestions(input.transcript_path);
  if (!questions.length) return false;
  const active = await op('projectActive', { project: proj.path });
  if (!active || !active.active) return false;
  process.stdout.write(JSON.stringify({
    decision: 'block',
    reason: `The taskboard is active for this project and your last message asks the user:\n${questions.map((q) => `- ${q}`).join('\n')}\n`
      + 'Push these questions to the taskboard with board_ask_many (one entry each: description, your recommendation if you have one, an id if they have one) so the user can answer them in the browser. Then end your turn with one short line saying the questions are on the board.',
  }));
  return true;
}
