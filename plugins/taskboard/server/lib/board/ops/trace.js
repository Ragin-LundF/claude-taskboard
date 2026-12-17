'use strict';
/**
 * Operations: changed files and test runs from the hooks and from git, commits.
 */

const { worktreeMain } = require('../../config');
const { resolveId, str, now } = require('../core');
const { traceCards, relPath, checkConflicts } = require('../trace');

const ops = {
  /** Leader: a git commit after the card's first edit touched its files. */
  markCommitted(state, a) {
    const t = state.tasks[resolveId(state, a.id)];
    if (t.committed && t.committed.hash === a.hash) return { __noChange: true };
    t.committed = { hash: str(a.hash, 64), at: str(a.at, 40) || now() };
    return { id: t.id };
  },

  /** Hook: files an agent edited while a card was in progress (matched by process id, else the only card in progress). */
  touchFiles(state, a) {
    const cards = traceCards(state, a);
    if (!cards.length) return { __noChange: true, cards: [] };
    // edits in a linked worktree of the project (one per agent in runners such as Orca): paths are relative to it
    const root = a.root && a.root !== a.project && worktreeMain(a.root) === a.project ? String(a.root) : null;
    for (const t of cards) {
      t.files = Array.isArray(t.files) ? t.files : [];
      for (const f of (a.files || []).slice(0, 20)) {
        const rel = relPath(root || a.project, f.path);
        if (!rel) continue;
        const i = t.files.findIndex((x) => x.path === rel);
        if (i >= 0) t.files.splice(i, 1);
        const entry = { path: rel, at: now(), hash: str(f.hash, 64) || null };
        if (root) entry.root = root;
        t.files.push(entry);
      }
      if (t.files.length > 200) t.files.splice(0, t.files.length - 200);
      if (!root) checkConflicts(state, t, (a.files || []).slice(0, 20).map((f) => relPath(a.project, f.path)).filter(Boolean));
    }
    return { cards: cards.map((t) => t.id) };
  },

  /** Leader: the card's changed files worked out from git (any tool or runner), and the snapshot taken when its work began. */
  gitSync(state, a) {
    const t = state.tasks[resolveId(state, a.id)];
    let changed = false;
    if (a.base !== undefined) { if (a.base) t.gitBase = { at: now(), head: a.base.head || null, dirty: a.base.dirty || {} }; else delete t.gitBase; changed = true; }
    if (Array.isArray(a.files) && a.files.length) {
      t.files = Array.isArray(t.files) ? t.files : [];
      for (const f of a.files.slice(0, 200)) {
        const rel = relPath(t.project, f.path);
        if (!rel) continue;
        const hash = str(f.hash, 64) || null;
        const i = t.files.findIndex((x) => x.path === rel && !x.root);
        if (i >= 0 && t.files[i].hash === hash) continue;
        if (i >= 0) t.files.splice(i, 1);
        t.files.push({ path: rel, at: now(), hash });
        changed = true;
      }
      if (t.files.length > 200) t.files.splice(0, t.files.length - 200);
    }
    return changed ? { id: t.id } : { __noChange: true };
  },

  /** Hook: the last test run of the card in progress. */
  testResult(state, a) {
    const cards = traceCards(state, a);
    if (!cards.length) return { __noChange: true, cards: [] };
    for (const t of cards) t.tests = { ok: !!a.ok, cmd: str(a.cmd, 120), summary: str(a.summary, 120) || null, at: now() };
    return { cards: cards.map((t) => t.id) };
  },
};

module.exports = ops;
