'use strict';
/**
 * Which Claude process belongs to which Claude session.
 *
 * Hooks know the session id but run as children of the Claude process (often through a shell);
 * the MCP server knows its Claude process but not the session id. A tiny file per session
 * (HOME/sessions/<sessionId>.json = { sessionId, pid, at }) joins the two, so the board can tell
 * whether the agent of a card is still running and count the tokens spent on a card.
 * Written by hooks, read by the board. Never sent to the model.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { HOME } = require('../config');

const DIR = path.join(HOME, 'sessions');
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'fish', 'ksh', 'tcsh', 'csh', 'env', 'cmd.exe', 'powershell', 'pwsh', 'timeout', 'nohup']);
const KEEP_MS = 21 * 24 * 3600 * 1000;

/** The nearest ancestor that is not a shell: the Claude process that ran this hook or MCP server. */
function claudePid(start = process.ppid) {
  if (process.platform === 'win32') return start;
  let cur = start;
  for (let i = 0; i < 6 && cur > 1; i++) {
    let out;
    try { out = execFileSync('ps', ['-o', 'ppid=,comm=', '-p', String(cur)], { encoding: 'utf8', timeout: 500 }).trim(); } catch { return start; }
    const m = /^(\d+)\s+(.*)$/.exec(out);
    if (!m) return start;
    const name = path.basename(m[2].trim()).replace(/^-/, '').toLowerCase();
    if (!SHELLS.has(name)) return cur;
    cur = Number(m[1]);
  }
  return start;
}

/** Remembers that `pid` runs `sessionId` (cheap: one small file, rewritten only when it changes). */
function register(sessionId, pid, cwd) {
  if (!sessionId || !pid) return;
  const id = String(sessionId).replace(/[^\w-]/g, '').slice(0, 80);
  if (!id) return;
  const file = path.join(DIR, `${id}.json`);
  try {
    const cur = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (cur.pid === pid && Date.now() - Date.parse(cur.at) < 3600000) return;
  } catch {}
  try {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ sessionId: id, pid, cwd: cwd || null, at: new Date().toISOString() }));
  } catch {}
}

/** pid → [sessionId…], newest last; drops files older than three weeks. */
function readAll() {
  const byPid = new Map();
  const bySession = new Map();
  let names = [];
  try { names = fs.readdirSync(DIR); } catch { return { byPid, bySession }; }
  for (const n of names) {
    if (!n.endsWith('.json')) continue;
    const f = path.join(DIR, n);
    try {
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (Date.now() - Date.parse(j.at) > KEEP_MS) { try { fs.unlinkSync(f); } catch {} continue; }
      if (!byPid.has(j.pid)) byPid.set(j.pid, []);
      byPid.get(j.pid).push(j.sessionId);
      bySession.set(j.sessionId, j.pid);
    } catch {}
  }
  return { byPid, bySession };
}

function alive(pid) {
  if (!pid) return null;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

module.exports = { claudePid, register, readAll, alive, DIR };
