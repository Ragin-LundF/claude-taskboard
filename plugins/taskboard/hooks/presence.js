#!/usr/bin/env node
'use strict';
/**
 * Notification / PermissionRequest / SessionEnd hook (1.23): tells the board what an agent does,
 * so its pet and chat window can show "needs your permission" or "ended".
 * hooks.json only starts it while a board page is open (.presence-on), and PermissionRequest only
 * while a chat window has "Answer permission prompts here" on (.permit-on). Prints nothing, except
 * an Allow once / Deny the user clicked on the board. With no answer within 60 s it exits silently
 * and the normal permission dialog shows in the terminal.
 */
const path = require('path');
const { request } = require(path.join(__dirname, '..', 'server', 'lib', 'node', 'client'));
const { claude } = require(path.join(__dirname, '..', 'server', 'lib', 'agents'));
const { claudePid } = require(path.join(__dirname, '..', 'server', 'lib', 'agents', 'sessions'));

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { raw += c; });
process.stdin.on('end', () => { main().catch(() => {}).finally(() => process.exit(0)); });
let killer = setTimeout(() => process.exit(0), 3000);
killer.unref();

async function op(name, args, ms = 1000) {
  const r = await request('POST', '/api/op', { op: name, args }, ms);
  return r.json && r.json.result;
}

async function main() {
  const input = JSON.parse(raw || '{}');
  const e = claude.hookEvent(input);
  if (!e || !e.session) return;
  const pid = claudePid();
  if (input.hook_event_name !== 'PermissionRequest') { await op('presenceEvent', { ...e, pid }); return; }

  const ask = await op('permAsk', { session: e.session, cwd: e.cwd, transcript: e.transcript, pid, tool: e.tool, toolName: e.toolName });
  if (!ask || !ask.wait) { await op('presenceEvent', { ...e, pid }); return; }
  clearTimeout(killer);
  const until = Date.now() + (Number(ask.sec) || 60) * 1000;
  killer = setTimeout(() => { op('permPoll', { session: e.session, id: ask.id, done: true }).finally(() => process.exit(0)); }, until - Date.now() + 2000);
  killer.unref();
  while (Date.now() < until) {
    await new Promise((ok) => setTimeout(ok, 700));
    let r;
    try { r = await op('permPoll', { session: e.session, id: ask.id }); } catch { return; }
    if (!r || r.end) return;
    if (r.decision === 'allow' || r.decision === 'deny') {
      // allow once only: no permanent rules are added from the board
      const decision = r.decision === 'allow' ? { behavior: 'allow' } : { behavior: 'deny', message: 'The user denied this on the taskboard.' };
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } }));
      return;
    }
  }
  await op('permPoll', { session: e.session, id: ask.id, done: true }).catch(() => {});
}
