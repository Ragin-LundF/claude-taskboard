'use strict';
/**
 * Running operations: on the leader directly, otherwise forwarded to the leader.
 */

const board = require('../board');
const attachments = require('../project/attachments');
const { request } = require('./client');
const { BROWSER_OPS, HOOK_OPS } = require('./security');

// operations that may move a card out of In progress: bring its git file list up to date first,
// so the review snapshot and "Since review" include files no hook saw
const GIT_PRESYNC = new Set(['update', 'finish', 'block', 'start', 'reviewInfo', 'mirrorTodos', 'mirrorTaskUpdate', 'archive']);

module.exports = {
  applyLocal(op, args) {
    if (op === 'usage') return this.usageSummary || { hasData: false, pending: true };
    if (BROWSER_OPS.has(op) || HOOK_OPS.has(op)) return this.chatOp(op, args);
    // 1.23: Stop / UserPromptSubmit already call takeAnswers; they bring their presence event along
    if (op === 'takeAnswers' && args && args.presence) { try { if (this.chat && this.chat.event(args.presence)) setImmediate(() => this.tickPresence()); } catch {} args = { ...args }; delete args.presence; }
    if (op === 'takeAnswers' || op === 'pendingFor') args = { ...args, deadPids: this.deadAskerPids(), livePids: this.livePids() };
    if (op === 'pauseState') args = { ...args, livePids: this.livePids() };
    if (op === 'writeDecisions') return this.writeDecisions(args);
    if (op === 'writeRelease') return this.writeRelease(args);
    if (op === 'dropUpload') return this.dropUpload(args);
    // attachments: only files in the attachments folder of the answer's or note's own project
    if ((op === 'answer' || op === 'addNote') && args && args.attachments != null) {
      const q = op === 'answer' && (this.state.questions || {})[String(args.id || '').toUpperCase().replace(/^(\d+)$/, 'Q-$1')];
      const proj = op === 'answer' ? q && q.project : args.project;
      args = { ...args, attachments: attachments.check(proj, args.attachments) };
    }
    if (GIT_PRESYNC.has(op)) this.syncGit({ maxAgeMs: 2000 });
    const projectsBefore = Object.keys(this.state.projects || {}).length;
    const { result, changed } = board.apply(this.state, op, args);
    if (changed) this.updateAnswerMarker();
    if (changed && op !== 'gitSync') this.gitBases();
    if (changed && this.avatars && Object.keys(this.state.projects || {}).length !== projectsBefore) {
      try { this.avatars.refresh(Object.keys(this.state.projects)); } catch {} // a new project may bring its own agents
    }
    if (op === 'setLimitsSource') { clearInterval(this.apiTimer); this.apiTimer = null; this.updateApiPolling(); }
    if (changed) { this.scheduleSave(); if (this.derived) { try { this.refreshDerived(); } catch {} } this.broadcast(); }
    return result;
  },

  /** Run an operation: locally when leading, otherwise via the leader. */
  async op(op, args) {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (this.role !== 'leader' && this.role !== 'follower') await this.elect();
      if (this.role === 'conflict') throw new Error(this.conflict);
      if (this.role === 'leader') return this.applyLocal(op, args);
      try {
        const r = await request('POST', '/api/op', { op, args });
        if (r.status === 200) return r.json.result;
        if (r.json && r.json.error) throw Object.assign(new Error(r.json.error), { fromLeader: true });
        throw new Error(`leader answered HTTP ${r.status}`);
      } catch (e) {
        if (e.fromLeader) throw e;
        // leader vanished between calls — run an election and retry
        this.role = 'starting';
        await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
      }
    }
    throw new Error('Could not reach or become the board leader');
  },
};
