'use strict';
/**
 * The chat window's view of a session log, read incrementally.
 */

const fs = require('fs');
const agents = require('../agents');
const { lines, readRange } = require('./jsonl');
const { sid, TAIL_BYTES, READ_MAX } = require('./timing');

module.exports = {
  /** A chat item list from the session's log, from byte `after` (0 = the last ~400 KB). */
  read(session, after) {
    const id = sid(session);
    let r = this.live.get(id);
    if (!r) {
      const d = this.diskSessions().find((x) => sid(x.sessionId) === id);
      if (!d || !this.projectOf(d.cwd)) return { error: 'This session is not in a project on the board.' };
      r = { session: id, adapter: 'claude', project: this.projectOf(d.cwd) };
    }
    if (!r.project) return { error: 'This session is not in a project on the board.' };
    const ad = agents.get(r.adapter);
    const file = ad.transcriptFor(id, r.hint);
    if (!file) return { items: [], next: 0, size: 0, missing: true };
    const size = fs.statSync(file).size;
    let start = Number(after) || 0;
    if (start > size || start < 0) start = 0;
    const first = !start;
    if (first) start = Math.max(0, size - TAIL_BYTES);
    const end = Math.min(size, start + READ_MAX);
    const { list, used } = lines(readRange(file, start, end), first && start > 0);
    const items = [];
    for (const j of list) items.push(...ad.parseLine(j));
    return { items, next: start + used, size, cut: first && start > 0, reset: !first && Number(after) > size };
  },
};
