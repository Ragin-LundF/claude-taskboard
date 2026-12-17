'use strict';
/**
 * Reading new lines of the session logs into usage entries.
 */

const fs = require('fs');
const os = require('os');
const { detectProject } = require('../config');
const { transcriptRoots, walk, readRange } = require('./files');
const { RETAIN_MS } = require('./totals');

module.exports = {
  /** What the last scans saw, so the usage panel can explain missing numbers (no tokens involved). */
  resetStats() {
    this.stats = { roots: [], lines: { read: 0, counted: 0, noUsage: 0, notAssistant: 0, noModel: 0, synthetic: 0, badJson: 0, badTime: 0, old: 0, duplicate: 0 }, samples: {}, lastScan: null, scanMs: 0 };
  },

  skip(reason, line) {
    this.stats.lines[reason]++;
    if (!this.stats.samples[reason] && line) this.stats.samples[reason] = line.slice(0, 160);
    return false;
  },

  project(cwd) {
    if (!cwd) return null;
    if (!this.projectCache.has(cwd)) this.projectCache.set(cwd, detectProject(cwd));
    return this.projectCache.get(cwd);
  },

  /** Scan for new transcript lines. Returns true when anything changed. Yields between files. */
  async scan(now = Date.now()) {
    if (this.scanning) return false;
    this.scanning = true;
    try { return await this.scanInner(now); } finally { this.scanning = false; }
  },

  async scanInner(now) {
    let changed = false;
    const cutoff = now - RETAIN_MS;
    const t0 = Date.now();
    const roots = [];
    for (const root of transcriptRoots(true)) {
      const info = { path: root.path.replace(os.homedir(), '~'), exists: root.ok, files: 0, recent: 0, newest: 0 };
      roots.push(info);
      if (!root.ok) continue;
      for (const file of walk(root.path)) {
        let st;
        try { st = fs.statSync(file); } catch { continue; }
        info.files++;
        if (st.mtimeMs > info.newest) info.newest = st.mtimeMs;
        if (st.mtimeMs < cutoff) continue;
        info.recent++;
        const known = this.files.get(file) || { offset: 0 };
        if (st.size < known.offset) known.offset = 0;
        this.files.set(file, known);
        if (st.size === known.offset) continue;
        await new Promise((r) => setImmediate(r)); // keep the MCP server responsive on big histories
        // only consume complete lines, so a half-written line (or UTF-8 char) is read next time
        const buf = readRange(file, known.offset, st.size);
        const lastNl = buf.lastIndexOf(0x0a);
        if (lastNl < 0) continue;
        known.offset += lastNl + 1;
        for (const line of buf.subarray(0, lastNl).toString('utf8').split('\n')) if (this.ingest(line, cutoff)) changed = true;
      }
    }
    this.stats.roots = roots; this.stats.lastScan = now; this.stats.scanMs = Date.now() - t0;
    const before = this.entries.length;
    if (this.entries.length && this.entries[0].t < cutoff) this.entries = this.entries.filter((e) => e.t >= cutoff);
    if (this.entries.length !== before) changed = true;
    if (changed) { this.entries.sort((a, b) => a.t - b.t); this.version++; }
    return changed;
  },

  ingest(line, cutoff) {
    if (!line) return false;
    this.stats.lines.read++;
    if (line.indexOf('"usage"') < 0) return this.skip('noUsage');
    let j;
    try { j = JSON.parse(line); } catch { return this.skip('badJson', line); }
    // tolerant: usage / model / timestamp may sit on the message or on the line itself
    const msg = j.message && typeof j.message === 'object' ? j.message : j;
    const us = msg.usage || j.usage;
    if (!us || typeof us !== 'object') return this.skip('noUsage');
    if (j.type !== 'assistant' && msg.role !== 'assistant') return this.skip('notAssistant', line);
    const model = msg.model || j.model;
    if (!model) return this.skip('noModel', line);
    if (model === '<synthetic>') return this.skip('synthetic');
    const ts = j.timestamp || msg.timestamp || j.time;
    const t = typeof ts === 'number' ? (ts < 1e12 ? ts * 1000 : ts) : Date.parse(ts);
    if (!Number.isFinite(t)) return this.skip('badTime', line);
    if (t < cutoff) return this.skip('old');
    const key = `${msg.id || j.uuid || ''}:${j.requestId || msg.requestId || ''}`;
    if (key !== ':') { if (this.seen.has(key)) return this.skip('duplicate'); this.seen.add(key); }
    this.stats.lines.counted++;
    const cwTotal = us.cache_creation_input_tokens || 0;
    const cc = us.cache_creation || {};
    const cw1 = cc.ephemeral_1h_input_tokens || 0;
    const u = {
      in: us.input_tokens || 0,
      out: us.output_tokens || 0,
      cr: us.cache_read_input_tokens || 0,
      cw1,
      cw5: cc.ephemeral_5m_input_tokens != null ? cc.ephemeral_5m_input_tokens : Math.max(0, cwTotal - cw1),
    };
    const proj = this.project(j.cwd);
    this.entries.push({
      t,
      session: j.sessionId || 'unknown',
      project: proj ? proj.path : null,
      projectName: proj ? proj.name : null,
      model,
      tokens: u.in + u.out + u.cr + u.cw5 + u.cw1,
      out: u.out,
      context: u.in + u.cr + u.cw5 + u.cw1,
      cost: this.cost(model, u),
    });
    return true;
  },
};
