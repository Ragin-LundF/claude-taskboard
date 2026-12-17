'use strict';
/**
 * Marker files the hooks test before doing any work (.answers-ready, .work-active).
 */

const fs = require('fs');
const path = require('path');
const { HOME } = require('../config');
const { log } = require('./log');

module.exports = {
  /** Marker file that exists only while answered questions wait for pickup; hooks test it before doing any work. */
  updateAnswerMarker() {
    if (!this.state) return;
    const marker = path.join(HOME, '.answers-ready');
    const waiting = Object.values(this.state.questions || {}).filter((q) => q.status === 'answered' && !q.delivered);
    const msgs = (this.state.messages || []).filter((m) => !m.delivered);
    try {
      if (waiting.length || msgs.length) {
        fs.mkdirSync(HOME, { recursive: true });
        fs.writeFileSync(marker, JSON.stringify([...waiting.map((q) => ({ id: q.id, pid: q.askerPid, project: q.project })), ...msgs.map((m) => ({ id: m.id, project: m.project }))]));
      } else if (fs.existsSync(marker)) fs.unlinkSync(marker);
    } catch (e) { log('answer marker failed', e.message); }
    // while a card is in progress, the trace hook (changed files, test runs) may do its work; otherwise it exits at once
    const work = path.join(HOME, '.work-active');
    const active = Object.values(this.state.tasks).filter((t) => t.status === 'in_progress' && !t.archived);
    try {
      if (active.length) { fs.mkdirSync(HOME, { recursive: true }); const body = JSON.stringify(active.map((t) => t.project).filter((v, i, a) => a.indexOf(v) === i)); if (this.workMarker !== body || !fs.existsSync(work)) { fs.writeFileSync(work, body); this.workMarker = body; } }
      else if (fs.existsSync(work)) { fs.unlinkSync(work); this.workMarker = null; }
    } catch (e) { log('work marker failed', e.message); }
  },
};
