'use strict';
/**
 * Leader election: one node per machine owns the port and the state; the others follow.
 * Also the handover to a newer plugin version and shutdown.
 */

const http = require('http');
const { AvatarIndex } = require('../agents/avatars');
const board = require('../board');
const { ChatHub } = require('../chat');
const { APP_ID, PORT, HOST } = require('../config');
const { UsageTracker } = require('../usage');
const { request } = require('./client');
const { log } = require('./log');
const { newer, VERSION } = require('./version');

const GIT_SYNC_MS = Number(process.env.TASKBOARD_GIT_SYNC_MS || 20000);
const PRESENCE_MS = 2000;

module.exports = {
  async start() {
    await this.elect();
    this.watchTimer = setInterval(() => this.watch().catch(() => {}), 2000);
    this.watchTimer.unref();
  },

  async watch() {
    if (this.role === 'leader') return;
    const ok = await this.leaderAlive();
    if (!ok) await this.elect();
  },

  async leaderAlive() {
    try {
      const r = await request('GET', '/api/health', null, 1000);
      return r.status === 200 && r.json && r.json.app === APP_ID;
    } catch { return false; }
  },

  async leaderInfo() {
    try {
      const r = await request('GET', '/api/health', null, 1000);
      return r.status === 200 && r.json && r.json.app === APP_ID ? r.json : null;
    } catch { return null; }
  },

  async elect() {
    if (this.role === 'leader') return;
    let won = await this.tryListen();
    if (!won) {
      // a session with a newer plugin version takes the board over from an older leader
      const info = await this.leaderInfo();
      if (info && !this.keeper && (info.keeper || newer(VERSION, info.version))) {
        try {
          const r = await request('POST', '/api/handover', { version: VERSION }, 3000);
          if (r.status === 200) {
            log(`taking over the board from v${info.version || '?'} (pid ${info.pid})`);
            for (let i = 0; i < 20 && !won; i++) { await new Promise((res) => setTimeout(res, 150)); won = await this.tryListen(); }
          }
        } catch { /* old leaders don't support handover */ }
      }
    }
    if (won) { this.becomeLeader(); return; }
    if (await this.leaderAlive()) {
      if (this.role !== 'follower') log('following existing board at', this.url);
      this.role = 'follower';
      this.conflict = null;
    } else {
      this.role = 'conflict';
      this.conflict = `Port ${PORT} is used by another program. Set TASKBOARD_PORT to a free port.`;
    }
  },

  tryListen() {
    return new Promise((resolve) => {
      const srv = http.createServer((req, res) => this.handle(req, res).catch((e) => {
        log('request error', e.stack || e);
        if (!res.headersSent) res.writeHead(500);
        res.end();
      }));
      srv.once('error', () => resolve(false));
      srv.listen(PORT, HOST, () => { this.server = srv; resolve(true); });
    });
  },

  becomeLeader() {
    this.role = 'leader';
    this.conflict = null;
    this.state = this.load();
    this.state.waiters = {}; // runtime only
    log('leading board at', this.url);
    try { const { changed } = board.apply(this.state, 'cleanup', {}); if (changed) this.scheduleSave(); } catch (e) { log('cleanup failed', e.message); }
    this.updateAnswerMarker();
    this.updateApiPolling();
    this.avatars = new AvatarIndex();
    this.derived = { alive: {}, usage: {} };
    this.derivedSig = '';
    const scanLocal = () => {
      let changed = false;
      try { changed = this.avatars.refresh(Object.keys(this.state.projects || {})); } catch (e) { log('avatar scan failed', e.message); }
      if (this.refreshDerived() || changed) this.broadcast();
    };
    scanLocal();
    this.avatarTimer = setInterval(scanLocal, 15000);
    this.avatarTimer.unref();
    this.chat = new ChatHub(this);
    this.chat.setPresenceMarker(this.clients.size > 0);
    this.presenceTimer = setInterval(() => { if (this.clients.size) this.tickPresence(); }, PRESENCE_MS);
    this.presenceTimer.unref();
    this.gitTimer = setInterval(() => { this.syncGit(); try { this.checkCommitted(); } catch (e) { log('commit check failed', e.message); } }, GIT_SYNC_MS);
    this.gitTimer.unref();
    if (process.env.TASKBOARD_USAGE !== '0') {
      this.usage = new UsageTracker();
      const tick = () => this.refreshUsage().catch((e) => log('usage scan failed', e.message));
      setImmediate(tick);
      this.usageTimer = setInterval(tick, 15000);
      this.usageTimer.unref();
    }
  },

  /** Give the port to a newer session; this node continues as a follower. */
  stepDown(byVersion) {
    if (this.role !== 'leader') return;
    log(`handing the board over to v${byVersion}`);
    try { this.saveNow(); } catch (e) { log('save before handover failed', e.message); }
    clearInterval(this.usageTimer); clearInterval(this.apiTimer); this.apiTimer = null; clearInterval(this.avatarTimer); clearInterval(this.gitTimer); clearInterval(this.presenceTimer);
    if (this.chat) { this.chat.stop(); this.chat = null; }
    for (const c of this.clients) { try { c.end(); } catch { /* ignore */ } }
    this.clients.clear();
    try { this.server.close(); if (this.server.closeAllConnections) this.server.closeAllConnections(); } catch { /* ignore */ }
    this.server = null;
    this.state = null;
    this.role = 'starting'; // the watch loop / next op finds the new leader
    if (this.keeper) { log('keeper handed the board to a session'); setTimeout(() => process.exit(0), 200); }
  },

  shutdown() {
    clearInterval(this.watchTimer);
    clearInterval(this.avatarTimer);
    clearInterval(this.usageTimer);
    clearInterval(this.apiTimer);
    clearInterval(this.gitTimer);
    clearInterval(this.presenceTimer);
    if (this.chat) this.chat.stop();
    if (this.role === 'leader') {
      try { this.saveNow(); } catch (e) { log('final save failed', e.message); }
      for (const c of this.clients) { try { c.end(); } catch { /* ignore */ } }
      try { this.server.close(); } catch { /* ignore */ }
    }
  },
};
