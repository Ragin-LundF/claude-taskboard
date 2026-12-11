'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = Number(process.env.TASKBOARD_PORT || 4747);
const HOST = '127.0.0.1';
const HOME = process.env.TASKBOARD_HOME || path.join(os.homedir(), '.claude', 'taskboard');
const BOARD_FILE = path.join(HOME, 'board.json');
const APP_ID = 'claude-taskboard';

/** Walk up from dir to the nearest git root; fall back to dir itself. */
function detectProject(dir) {
  const start = path.resolve(dir || process.cwd());
  let cur = start;
  for (;;) {
    if (fs.existsSync(path.join(cur, '.git'))) return { path: cur, name: path.basename(cur) || cur };
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return { path: start, name: path.basename(start) || start };
}

/**
 * The main repository of a linked git worktree (agent runners such as Orca give each agent its own
 * worktree), else null. Reads the worktree's .git file ("gitdir: <main>/.git/worktrees/<name>"), no git call.
 */
function worktreeMain(dir) {
  try {
    const dotgit = path.join(dir, '.git');
    if (!fs.statSync(dotgit).isFile()) return null;
    const m = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(dotgit, 'utf8'));
    if (!m) return null;
    const gitdir = path.resolve(dir, m[1]);
    const w = /^(.*)[\\/]\.git[\\/]worktrees[\\/][^\\/]+$/.exec(gitdir);
    return w && w[1] ? w[1] : null;
  } catch { return null; }
}

module.exports = { PORT, HOST, HOME, BOARD_FILE, APP_ID, detectProject, worktreeMain };
