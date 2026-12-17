'use strict';
/**
 * Values worked out from local files: which agents still run, tokens spent per card.
 */

const sessions = require('../agents/sessions');

module.exports = {
  /**
   * Per card: is the agent that has it in progress still running, and how many tokens were spent
   * on it (usage entries of its agent's session during its work periods; split evenly when one
   * session works on several cards at once). Local files only.
   */
  refreshDerived() {
    const map = sessions.readAll();
    const alive = {};
    const idx = new Map(); // session-id prefix → [{ id, from, to }]
    for (const t of Object.values(this.state.tasks)) {
      const work = Array.isArray(t.work) ? t.work : [];
      const open = work.length && !work[work.length - 1].to ? work[work.length - 1] : null;
      if (t.status === 'in_progress' && open && open.pid) alive[t.id] = sessions.alive(open.pid);
      for (const iv of work) {
        const keys = new Set();
        if (iv.session) keys.add(iv.session.slice(0, 8));
        if (iv.pid) for (const sid of map.byPid.get(iv.pid) || []) keys.add(sid.slice(0, 8));
        const from = Date.parse(iv.from); const to = iv.to ? Date.parse(iv.to) : Infinity;
        for (const k of keys) { if (!idx.has(k)) idx.set(k, []); idx.get(k).push({ id: t.id, from, to, n: work.indexOf(iv) }); }
      }
    }
    const usage = {};
    if (this.usage && idx.size) {
      for (const e of this.usage.entries) {
        const list = idx.get(String(e.session).slice(0, 8));
        if (!list) continue;
        const hits = list.filter((iv) => e.t >= iv.from && e.t <= iv.to);
        const ids = [...new Set(hits.map((iv) => iv.id))];
        for (const id of ids) {
          const u = usage[id] = usage[id] || { tokens: 0, cost: 0 };
          u.tokens += e.tokens / ids.length; u.cost += (e.cost || 0) / ids.length;
          const iv = hits.find((h) => h.id === id);
          u.periods = u.periods || {}; u.periods[iv.n] = (u.periods[iv.n] || 0) + e.tokens / ids.length;
        }
      }
      // parents also show what their subtasks used
      for (const [id, u] of Object.entries({ ...usage })) {
        let p = this.state.tasks[id] && this.state.tasks[id].parentId; let guard = 0;
        while (p && this.state.tasks[p] && guard++ < 20) {
          const pu = usage[p] = usage[p] || { tokens: 0, cost: 0, own: false };
          pu.subTokens = (pu.subTokens || 0) + u.tokens; pu.subCost = (pu.subCost || 0) + u.cost;
          p = this.state.tasks[p].parentId;
        }
      }
      for (const u of Object.values(usage)) { if (u.periods) for (const k of Object.keys(u.periods)) u.periods[k] = Math.round(u.periods[k]); u.tokens = Math.round(u.tokens); u.cost = Math.round(u.cost * 10000) / 10000; if (u.subTokens) { u.subTokens = Math.round(u.subTokens); u.subCost = Math.round(u.subCost * 10000) / 10000; } }
    }
    const sig = JSON.stringify([alive, usage]);
    if (sig === this.derivedSig) return false;
    this.derivedSig = sig;
    this.derived = { alive, usage };
    return true;
  },

  /** Process ids of all agents on the board that still run (to tell restarted sessions from running ones). */
  livePids() {
    const pids = new Set();
    for (const t of Object.values(this.state.tasks)) for (const w of t.work || []) if (w.pid) pids.add(w.pid);
    return [...pids].filter((pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } });
  },

  /** Process ids of askers with undelivered answers whose Claude process no longer exists. */
  deadAskerPids() {
    const pids = new Set(Object.values(this.state.questions || {}).filter((q) => q.status === 'answered' && !q.delivered && q.askerPid).map((q) => q.askerPid));
    return [...pids].filter((pid) => {
      try { process.kill(pid, 0); return false; } catch (e) { return e.code !== 'EPERM'; }
    });
  },
};
