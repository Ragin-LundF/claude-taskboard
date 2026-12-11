'use strict';
/**
 * Changed files of a card worked out from git, so the card lists every file no matter which tool,
 * shell command or agent runner made the change. Runs only in the leader, never in a hook.
 *  - snapshot(root): the commit and the files that were already changed when the card's work began.
 *  - changedSince(root, base): the files changed since then (content hashes, same as the trace hook).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const MAX_FILES = 200;
const OPTS = { encoding: 'utf8', timeout: 2500, maxBuffer: 4 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] };

function git(root, args) { return execFileSync('git', ['-C', root, ...args], OPTS); }
const split0 = (out) => String(out || '').split('\0').filter(Boolean);

/** Same hash as the trace hook, so "Since review" compares like with like. */
function fileHash(file) {
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return 'deleted';
    if (st.size > 2 * 1024 * 1024) return `size:${st.size}:${Math.round(st.mtimeMs)}`;
    return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex');
  } catch { return 'deleted'; }
}

/** Paths (relative to root) that differ from HEAD or are untracked, from `git status`. */
function dirtyPaths(root) {
  const out = []; const parts = split0(git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all']));
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p.length < 4) continue;
    out.push(p.slice(3));
    if (p[0] === 'R' || p[0] === 'C') i++; // renames carry the old path as the next entry
  }
  return out;
}

/** null when root is not a git repository (or git is missing). */
function snapshot(root) {
  try {
    const top = git(root, ['rev-parse', '--show-toplevel']).trim();
    if (!top || path.resolve(top) !== path.resolve(root)) return null; // only the project's own repository
    let head = null;
    try { head = git(root, ['rev-parse', '--verify', '-q', 'HEAD']).trim() || null; } catch { /* no commit yet */ }
    const dirty = {};
    for (const rel of dirtyPaths(root).slice(0, 500)) dirty[rel] = fileHash(path.join(root, rel));
    return { head, dirty };
  } catch { return null; }
}

/** Files changed since the snapshot: [{ path, hash }], or null when git can't tell. */
function changedSince(root, base) {
  if (!base) return null;
  try {
    const names = new Set();
    if (base.head) split0(git(root, ['diff', '--name-only', '-z', '--no-renames', base.head, '--'])).forEach((p) => names.add(p));
    else split0(git(root, ['ls-files', '-z'])).forEach((p) => names.add(p));
    split0(git(root, ['ls-files', '--others', '--exclude-standard', '-z'])).forEach((p) => names.add(p));
    const out = [];
    for (const rel of names) {
      if (rel.split('/').includes('..')) continue;
      const hash = fileHash(path.join(root, rel));
      if (base.dirty && base.dirty[rel] === hash) continue; // was already like this when the work began
      out.push({ path: rel, hash });
      if (out.length >= MAX_FILES) break;
    }
    return out;
  } catch { return null; }
}

module.exports = { snapshot, changedSince, fileHash };
