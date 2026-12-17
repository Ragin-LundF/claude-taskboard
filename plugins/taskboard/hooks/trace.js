#!/usr/bin/env node
'use strict';
/**
 * PostToolUse hook for Write / Edit / MultiEdit / NotebookEdit / Bash. Guarded in hooks.json by a file
 * test: it only starts while a card is in progress (the leader keeps .work-active).
 *  - File edits: tells the board which file changed (path + content hash), so the card lists its files.
 *  - Bash: recognises test runs and tells the board whether they passed.
 * In a linked git worktree (one per agent in runners such as Orca) the edits count for the main project.
 * Uses no tokens: it prints nothing for the agent.
 */
const fs = require('fs');
const path = require('path');
const { detectProject, worktreeMain } = require(path.join(__dirname, '..', 'server', 'lib', 'config'));
const { request } = require(path.join(__dirname, '..', 'server', 'lib', 'node', 'client'));
const { ancestorPids } = require('./lib/pids');
const { fileHash, TEST_RE, testOutcome } = require('./lib/testrun');

let raw = '';
if (require.main === module) {
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => { raw += c; });
  process.stdin.on('end', () => { main().catch(() => {}).finally(() => process.exit(0)); });
  setTimeout(() => process.exit(0), 4000).unref();
}

async function main() {
  const input = JSON.parse(raw || '{}');
  const proj = detectProject(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());
  // the folder the files live in; in a worktree whose own folder has no card, the card is on the main project
  let root = proj.path;
  const main = worktreeMain(proj.path);
  // only projects with a card in progress
  try {
    const home = process.env.TASKBOARD_HOME || path.join(require('os').homedir(), '.claude', 'taskboard');
    const active = JSON.parse(fs.readFileSync(path.join(home, '.work-active'), 'utf8'));
    if (Array.isArray(active) && !active.includes(proj.path)) {
      if (!main || !active.includes(main)) return;
      proj.path = main;
    }
  } catch { /* no marker: the shell guard normally stops us earlier */ }
  const tool = input.tool_name || '';
  const ti = input.tool_input || {};
  const tr = input.tool_response || {};
  if (/^(Write|Edit|MultiEdit|NotebookEdit)$/.test(tool)) {
    const file = ti.file_path || ti.notebook_path;
    if (!file) return;
    const abs = path.resolve(input.cwd || process.cwd(), file);
    const args = { pids: ancestorPids(), project: proj.path, files: [{ path: abs, hash: fileHash(abs) }] };
    if (root !== proj.path) args.root = root;
    await request('POST', '/api/op', { op: 'touchFiles', args }, 1500);
    return;
  }
  if (tool === 'Bash') {
    const cmd = String(ti.command || '');
    if (!TEST_RE.test(cmd)) return;
    const out = typeof tr === 'string' ? tr : `${tr.stdout || ''}\n${tr.stderr || ''}${tr.output || ''}`;
    const exit = typeof tr === 'object' ? (tr.exitCode ?? tr.exit_code ?? tr.returnCode ?? null) : null;
    const r = testOutcome(out, exit);
    if (!r) return;
    await request('POST', '/api/op', { op: 'testResult', args: { pids: ancestorPids(), project: proj.path, ok: r.ok, cmd: cmd.replace(/\s+/g, ' ').trim().slice(0, 120), summary: r.summary } }, 1500);
  }
}

module.exports = { testOutcome, TEST_RE };
