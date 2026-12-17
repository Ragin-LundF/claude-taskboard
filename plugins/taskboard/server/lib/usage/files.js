'use strict';
/**
 * Where Claude Code keeps session logs, and reading them.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

function transcriptRoots(withMissing) {
  const roots = [];
  if (process.env.TASKBOARD_TRANSCRIPTS) roots.push(...process.env.TASKBOARD_TRANSCRIPTS.split(path.delimiter));
  if (process.env.CLAUDE_CONFIG_DIR) for (const d of process.env.CLAUDE_CONFIG_DIR.split(',')) roots.push(path.join(d.trim(), 'projects'));
  roots.push(path.join(os.homedir(), '.claude', 'projects'), path.join(os.homedir(), '.config', 'claude', 'projects'));
  const ok = (r) => { try { return fs.statSync(r).isDirectory(); } catch { return false; } };
  const uniq = [...new Set(roots)];
  return withMissing ? uniq.map((r) => ({ path: r, ok: ok(r) })) : uniq.filter(ok);
}

function* walk(dir, depth = 0) {
  if (depth > 6) return;
  let list;
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const d of list) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) yield* walk(p, depth + 1);
    else if (d.isFile() && d.name.endsWith('.jsonl')) yield p;
  }
}

function readRange(file, start, end) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(end - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    return buf;
  } finally { fs.closeSync(fd); }
}

module.exports = { transcriptRoots, walk, readRange };
