'use strict';
/**
 * board.json on disk: load, save (atomic, debounced), and pushing the state to open pages.
 */

const fs = require('fs');
const board = require('../board');
const { BOARD_FILE, HOME } = require('../config');
const { log } = require('./log');

module.exports = {
  load() {
    try {
      const raw = fs.readFileSync(BOARD_FILE, 'utf8');
      const s = JSON.parse(raw);
      if (s && s.tasks && s.projects) return s;
      throw new Error('invalid board file');
    } catch (e) {
      if (e.code !== 'ENOENT') {
        try { fs.copyFileSync(BOARD_FILE, `${BOARD_FILE}.corrupt-${Date.now()}`); } catch { /* ignore */ }
        log('could not read board file, starting empty:', e.message);
      }
      return board.emptyState();
    }
  },

  saveNow() {
    if (this.role !== 'leader' || !this.state) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    fs.mkdirSync(HOME, { recursive: true });
    const tmp = `${BOARD_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2));
    fs.renameSync(tmp, BOARD_FILE);
  },

  scheduleSave() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => { try { this.saveNow(); } catch (e) { log('save failed', e.message); } }, 150);
  },

  broadcast() {
    const payload = `event: state\ndata: ${JSON.stringify(this.publicState())}\n\n`;
    for (const res of this.clients) res.write(payload);
  },
};
