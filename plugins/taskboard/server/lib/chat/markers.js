'use strict';
/**
 * Marker files the presence and permission hooks test before doing any work, and stopping the hub.
 */

const fs = require('fs');
const path = require('path');
const { HOME } = require('../config');
const { WATCH_FRESH_MS } = require('./timing');

module.exports = {
  /** .presence-on exists while a board page is open: only then do the presence hooks run. */
  setPresenceMarker(on) {
    const f = path.join(HOME, '.presence-on');
    try {
      if (on) { if (!fs.existsSync(f)) { fs.mkdirSync(HOME, { recursive: true }); fs.writeFileSync(f, String(process.pid)); } }
      else if (fs.existsSync(f)) fs.unlinkSync(f);
    } catch {}
  },

  /** .permit-on exists while a chat window has "Answer permission prompts here" on. */
  updatePermitMarker() {
    const on = [...this.watch.values()].some((w) => w.permit && Date.now() - w.at < WATCH_FRESH_MS);
    if (on === this.permitMarker) return;
    this.permitMarker = on;
    const f = path.join(HOME, '.permit-on');
    try {
      if (on) { fs.mkdirSync(HOME, { recursive: true }); fs.writeFileSync(f, String(process.pid)); }
      else if (fs.existsSync(f)) fs.unlinkSync(f);
    } catch {}
  },

  stop() { this.setPresenceMarker(false); this.permitMarker = null; this.watch.clear(); this.updatePermitMarker(); for (const h of this.holds.values()) h.released = true; },
};
