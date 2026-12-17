'use strict';
/**
 * Changed files from git for cards in progress, and commits that touched finished cards.
 */

const gitchanges = require('../project/gitchanges');
const { log } = require('./log');

module.exports = {
  /** Cards whose files git may fill in: in progress, not a parent (its children have their own), not a mirrored todo. */
  gitCards() {
    const tasks = Object.values(this.state.tasks);
    const parents = new Set(tasks.map((t) => t.parentId).filter(Boolean));
    return tasks.filter((t) => t.status === 'in_progress' && !t.archived && !parents.has(t.id) && t.source !== 'mirror');
  },

  /** Snapshot when a card's work begins; forget it once the card is finished (rework after that starts fresh). */
  gitBases() {
    if (!this.state) return;
    this.gitNoRepo = this.gitNoRepo || new Map();
    for (const t of this.gitCards()) {
      if (t.gitBase) continue;
      const miss = this.gitNoRepo.get(t.project);
      if (miss && Date.now() - miss < 60000) continue;
      const base = gitchanges.snapshot(t.project);
      if (!base) { this.gitNoRepo.set(t.project, Date.now()); continue; }
      this.applyLocal('gitSync', { id: t.id, base });
    }
    for (const t of Object.values(this.state.tasks)) if (t.gitBase && (t.status === 'done' || t.archived)) this.applyLocal('gitSync', { id: t.id, base: null });
  },

  /**
   * Adds the files git sees changed since the card's work began, whatever made the change. Only for the
   * single card in progress in a project: with several, git can't tell whose change it was (the hook can).
   */
  syncGit(opts = {}) {
    if (this.role !== 'leader' || !this.state) return;
    this.gitSyncedAt = this.gitSyncedAt || {};
    const cards = this.gitCards();
    const perProject = {};
    for (const t of cards) perProject[t.project] = (perProject[t.project] || 0) + 1;
    for (const t of cards) {
      if (!t.gitBase || perProject[t.project] !== 1) continue;
      if (opts.maxAgeMs && Date.now() - (this.gitSyncedAt[t.id] || 0) < opts.maxAgeMs) continue;
      this.gitSyncedAt[t.id] = Date.now();
      const files = gitchanges.changedSince(t.project, t.gitBase);
      if (files && files.length) { try { this.applyLocal('gitSync', { id: t.id, files }); } catch (e) { log('git sync failed', e.message); } }
    }
  },

  /** 1.21: finished cards whose files a later git commit touched get "committed". A few cards per tick. */
  checkCommitted() {
    if (this.role !== 'leader' || !this.state) return;
    this.commitChecked = this.commitChecked || {};
    const since = Date.now() - 30 * 86400000;
    const cards = Object.values(this.state.tasks).filter((t) => t.status === 'done' && !t.committed && Array.isArray(t.files) && t.files.length && Date.parse(t.finishedAt || 0) > since)
      .filter((t) => Date.now() - (this.commitChecked[t.id] || 0) > 120000).slice(0, 5);
    for (const t of cards) {
      this.commitChecked[t.id] = Date.now();
      const first = Math.min(...t.files.map((f) => Date.parse(f.at) || Date.now()));
      const files = t.files.filter((f) => !f.root).slice(-20).map((f) => f.path);
      if (!files.length) continue;
      try {
        const out = require('child_process').execFileSync('git', ['-C', t.project, 'log', '-1', `--since=${Math.floor(first / 1000) - 60}`, '--format=%H %cI', '--', ...files], { encoding: 'utf8', timeout: 2500, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
        if (out) { const [hash, at] = out.split(' '); this.applyLocal('markCommitted', { id: t.id, hash, at }); }
      } catch { /* not a repository, or git is missing */ }
    }
  },
};
