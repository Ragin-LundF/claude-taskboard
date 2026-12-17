'use strict';
/**
 * The state the board page receives, and the workflow templates.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const board = require('../board');
const a2ui = require('../board/a2ui');
const { HOME, BOARD_FILE } = require('../config');
const { VERSION } = require('./version');

module.exports = {
  /** Projects with a flag when their folder is gone (checked at most once a minute per project). */
  projectsView() {
    const out = {}; const now = Date.now(); this.dirCache = this.dirCache || new Map();
    for (const [p, v] of Object.entries(this.state.projects)) {
      let c = this.dirCache.get(p);
      if (!c || now - c.at > 60000) { let ok = true; try { ok = !path.isAbsolute(p) || fs.existsSync(p); } catch { ok = true; } c = { ok, at: now }; this.dirCache.set(p, c); }
      out[p] = c.ok ? v : { ...v, missing: true };
    }
    return out;
  },

  publicState() {
    const d = this.derived || { alive: {}, usage: {} };
    const tilde = (x) => String(x).replace(os.homedir(), '~');
    return { serverVersion: VERSION, server: { pid: process.pid, home: tilde(HOME), boardFile: tilde(BOARD_FILE), user: os.userInfo().username, startedAt: this.startedAt || null }, rev: this.state.rev, projects: this.projectsView(),
      tasks: Object.values(this.state.tasks).map(({ work, gitBase, ...t }) => ({ ...t, agentAlive: d.alive[t.id] ?? null, usage: d.usage[t.id] || null,
        work: Array.isArray(work) ? work.map((w, i) => ({ name: w.name || null, from: w.from, to: w.to, tokens: ((d.usage[t.id] || {}).periods || {})[i] || 0 })) : [] })), questions: Object.values(this.state.questions || {}).map((q) => ({ ...q, kind: a2ui.legacyKind(q), options: (q.options || []).map(board.normOption).filter(Boolean) })), limits: board.effectiveLimits(this.state), bridge: this.state.bridge || null,
      waiters: Object.values(this.state.waiters || {}).filter((w) => { try { process.kill(w.pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }),
      waitSupport: this.state.waitSupport || {},
      messages: (this.state.messages || []).slice(-60),
      notes: Object.values(this.state.notes || {}).filter((n) => !n.hidden).slice(-100),
      pauses: Object.values(this.state.pauses || {}),
      avatars: this.avatars ? this.avatars.view : { global: {}, byProject: {} },
      releases: this.state.releases || [],
      templates: this.templates(),
      limitsSources: {
        source: (this.state.limitsConfig && this.state.limitsConfig.source) || 'statusline',
        statusline: ((this.state.limitsBySource || {}).statusline || this.state.limits || {}).updatedAt || null,
        api: ((this.state.limitsBySource || {}).api || {}).updatedAt || null,
        apiStatus: (this.state.limitsStatus || {}).api || null,
      } };
  },

  /** 1.21: workflow templates: built in, or ~/.claude/taskboard/templates.json ([{name, steps:[{title, agent}]}]). Read once. */
  templates() {
    if (this.tpl) return this.tpl;
    let own = null;
    try {
      const j = JSON.parse(fs.readFileSync(path.join(HOME, 'templates.json'), 'utf8'));
      if (Array.isArray(j)) own = j.filter((x) => x && x.name && Array.isArray(x.steps)).slice(0, 20).map((x) => ({ name: String(x.name).slice(0, 60), steps: x.steps.slice(0, 12).map((st) => ({ title: String((st && st.title) || '').slice(0, 200), agent: st && st.agent ? String(st.agent).slice(0, 80) : '', description: st && st.description ? String(st.description).slice(0, 2000) : '' })).filter((st) => st.title) })).filter((x) => x.steps.length);
    } catch { /* none or broken: the built-in ones */ }
    this.tpl = own && own.length ? own : [
      { name: 'Feature', steps: [{ title: 'Write the spec', agent: 'Anna' }, { title: 'UX review', agent: 'Kreta' }, { title: 'Build', agent: 'Bob' }, { title: 'Review', agent: 'Walter' }], builtIn: true },
      { name: 'Bug fix', steps: [{ title: 'Fix', agent: 'Bob' }, { title: 'Review', agent: 'Walter' }], builtIn: true },
    ];
    return this.tpl;
  },
};
