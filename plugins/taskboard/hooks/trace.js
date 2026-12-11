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
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { detectProject, worktreeMain } = require(path.join(__dirname, '..', 'server', 'lib', 'config'));
const { request } = require(path.join(__dirname, '..', 'server', 'lib', 'node'));

let raw = '';
if (require.main === module) {
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => { raw += c; });
  process.stdin.on('end', () => { main().catch(() => {}).finally(() => process.exit(0)); });
  setTimeout(() => process.exit(0), 4000).unref();
}

function ancestorPids() {
  const pids = [process.ppid];
  if (process.platform === 'win32') return pids;
  let cur = process.ppid;
  for (let i = 0; i < 5; i++) {
    try {
      const p = Number(execFileSync('ps', ['-o', 'ppid=', '-p', String(cur)], { encoding: 'utf8', timeout: 500 }).trim());
      if (!p || p <= 1) break;
      pids.push(p); cur = p;
    } catch { break; }
  }
  return pids;
}

function fileHash(file) {
  try {
    const st = fs.statSync(file);
    if (st.size > 2 * 1024 * 1024) return `size:${st.size}:${Math.round(st.mtimeMs)}`;
    return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex');
  } catch { return 'deleted'; }
}

// test commands of common build tools
const TEST_RE = /(^|[\s;&|(])((\.\/)?gradlew?(\.bat)?\b[^\n]*\b(test|check|build)\b|mvnw?\b[^\n]*\b(test|verify|install)\b|(npm|pnpm|yarn|bun)\s+(run\s+)?test\b|npx\s+(jest|vitest|playwright)\b|(jest|vitest)\b(\s|$)|pytest\b|python3?\s+-m\s+pytest\b|go\s+test\b|cargo\s+test\b|dotnet\s+test\b)/;

/** Pass / fail and a short summary from a test run's output (exit code first, when the hook gets one). */
function testOutcome(out, exitCode) {
  const o = String(out || '');
  let passed = null; let failed = null; let m;
  if ((m = /Tests:\s+(?:(\d+) failed,\s+)?(?:\d+ skipped,\s+)?(\d+) passed/.exec(o))) { failed = Number(m[1] || 0); passed = Number(m[2]); } // jest
  else if ((m = /Tests\s+(?:(\d+) failed\s*\|\s*)?(\d+) passed/.exec(o))) { failed = Number(m[1] || 0); passed = Number(m[2]); } // vitest
  else if ((m = /=+ (?:(\d+) failed, )?(\d+) passed/.exec(o)) || (m = /=+ (\d+) failed(?:, (\d+) passed)?/.exec(o))) { // pytest
    if (/=+ \d+ failed/.test(m[0]) && !/passed.*failed/.test(m[0])) { failed = Number(m[1]); passed = Number(m[2] || 0); } else { failed = Number(m[1] || 0); passed = Number(m[2]); }
  } else if ((m = /test result: \w+\. (\d+) passed; (\d+) failed/.exec(o))) { passed = Number(m[1]); failed = Number(m[2]); } // cargo
  else if ((m = /Tests run: (\d+), Failures: (\d+), Errors: (\d+)/g.exec(o))) { const all = [...o.matchAll(/Tests run: (\d+), Failures: (\d+), Errors: (\d+)/g)].pop(); const run = Number(all[1]); failed = Number(all[2]) + Number(all[3]); passed = run - failed; } // maven
  else if ((m = /(\d+) tests? completed, (\d+) failed/.exec(o))) { failed = Number(m[2]); passed = Number(m[1]) - failed; } // gradle
  const failText = /BUILD FAILED|BUILD FAILURE|\bFAILED\b|^FAIL\b|\b\d+ failed\b|Exit code [1-9]/m.test(o);
  const okText = /BUILD SUCCESSFUL|BUILD SUCCESS\b|^ok\s|\ball \d+ passed\b|\b\d+ passed\b/m.test(o);
  let ok;
  if (exitCode != null && exitCode !== '') ok = Number(exitCode) === 0;
  else if (failed != null) ok = failed === 0;
  else if (failText) ok = false;
  else if (okText) ok = true;
  else return null; // can't tell: change nothing
  const summary = passed != null ? `${passed} passed${failed ? `, ${failed} failed` : ''}` : null;
  return { ok, summary };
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
