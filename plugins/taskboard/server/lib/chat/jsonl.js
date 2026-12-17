'use strict';
/**
 * Reading session logs (JSON lines) in byte ranges.
 */

const fs = require('fs');

function readRange(file, start, end) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(Math.max(0, end - start));
    fs.readSync(fd, buf, 0, buf.length, start);
    return buf;
  } finally { fs.closeSync(fd); }
}

/** Complete JSON lines in buf (a trailing partial line is left for later); bytes consumed. */
function lines(buf, skipFirst) {
  let from = 0;
  if (skipFirst) { const nl = buf.indexOf(10); from = nl < 0 ? buf.length : nl + 1; }
  const last = buf.lastIndexOf(10);
  if (last < from) return { list: [], used: from };
  const out = [];
  for (const l of buf.slice(from, last).toString('utf8').split('\n')) {
    if (!l.trim()) continue;
    try { out.push(JSON.parse(l)); } catch { /* partial or broken line */ }
  }
  return { list: out, used: last + 1 };
}

module.exports = { readRange, lines };
