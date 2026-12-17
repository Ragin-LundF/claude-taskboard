'use strict';
/**
 * Presence: which sessions run in projects on the board, and what they do right now.
 */

const fs = require('fs');
const path = require('path');
const agents = require('../agents');
const sessions = require('../agents/sessions');
const { detectProject, worktreeMain } = require('../config');
const { lines, readRange } = require('./jsonl');
const { str, sid, ENDED_KEEP_MS, PERM_MS, WATCH_FRESH_MS, WORKING_MS, DONE_MS, IDLE_MS } = require('./timing');

module.exports = {
  /** The board project a folder belongs to (the folder itself, a parent, or the main repo of a worktree), else null. */
  projectOf(cwd) {
    if (!cwd || !this.state) return null;
    const c = this.projCache.get(cwd);
    if (c && Date.now() - c.at < 30000 && (c.p == null || (this.state.projects || {})[c.p])) return c.p;
    const p = this.findProject(cwd);
    if (this.projCache.size > 500) this.projCache.clear();
    this.projCache.set(cwd, { p, at: Date.now() });
    return p;
  },

  findProject(cwd) {
    const projects = this.state.projects || {};
    const p = detectProject(cwd).path;
    if (projects[p]) return p;
    const main = worktreeMain(p);
    if (main && projects[main]) return main;
    const abs = path.resolve(cwd);
    return Object.keys(projects).find((k) => abs === k || abs.startsWith(k + path.sep)) || null;
  },

  diskSessions() {
    let names = [];
    try { names = fs.readdirSync(sessions.DIR); } catch { return []; }
    const out = [];
    const keep = new Set();
    for (const n of names) {
      if (!n.endsWith('.json')) continue;
      const f = path.join(sessions.DIR, n);
      keep.add(f);
      try {
        const mtime = fs.statSync(f).mtimeMs;
        let c = this.fileCache.get(f);
        if (!c || c.mtime !== mtime) { c = { mtime, data: JSON.parse(fs.readFileSync(f, 'utf8')) }; this.fileCache.set(f, c); }
        if (c.data && c.data.sessionId) out.push(c.data);
      } catch {}
    }
    for (const f of this.fileCache.keys()) if (!keep.has(f)) this.fileCache.delete(f);
    return out;
  },

  record(id, seed = {}) {
    let r = this.live.get(id);
    if (!r) {
      r = { session: id, adapter: seed.adapter || 'claude', pid: null, cwd: null, project: null, size: 0, activityAt: 0, act: null, tool: null, hook: null, hookAt: 0, message: null, agentType: null, turnEndAt: 0, ended: 0, hint: null, firstSeen: Date.now() };
      this.live.set(id, r);
    }
    if (seed.pid && !r.pid) r.pid = Number(seed.pid) || null;
    if (seed.cwd && !r.cwd) r.cwd = seed.cwd;
    if (seed.transcript && !r.hint) r.hint = seed.transcript;
    if (seed.agentType) r.agentType = str(seed.agentType, 80);
    if (!r.project && r.cwd) r.project = this.projectOf(r.cwd);
    return r;
  },

  /** New lines of a session's log since the last look: updates its activity. */
  follow(r) {
    const ad = agents.get(r.adapter);
    const file = ad.transcriptFor(r.session, r.hint);
    if (!file) return;
    let st; try { st = fs.statSync(file); } catch { return; }
    if (st.size < r.size) r.size = 0; // rewritten
    if (st.size === r.size) return;
    const start = r.size ? r.size : Math.max(0, st.size - 64000);
    const { list, used } = lines(readRange(file, start, st.size), start > 0 && !r.size);
    r.size = start + used;
    for (const j of list) {
      const a = ad.activity(j);
      if (!a) continue;
      r.act = a.kind;
      if (a.kind === 'tool') r.tool = a.tool;
      if (a.kind === 'turn-end') r.turnEndAt = Date.parse(j.timestamp) || st.mtimeMs;
      r.activityAt = Math.max(r.activityAt, Date.parse(j.timestamp) || st.mtimeMs);
    }
  },

  /** Re-read sessions and logs; true when the view changed. */
  refresh(now = Date.now()) {
    if (!this.state) return false;
    const seen = new Set();
    for (const d of this.diskSessions()) {
      const id = sid(d.sessionId);
      if (!id || !d.pid) continue;
      // a session file the hooks have not touched for a day is not brought back (its process id may be reused)
      if (now - Date.parse(d.at) > 86400000 && !this.live.has(id)) continue;
      const proj = this.projectOf(d.cwd);
      if (!proj) continue;
      const alive = sessions.alive(d.pid);
      if (!alive && !this.live.has(id)) continue;
      const r = this.record(id, { pid: d.pid, cwd: d.cwd });
      if (r.pid !== Number(d.pid) && alive) r.pid = Number(d.pid); // resumed in a new process
      r.project = proj;
      seen.add(id);
      if (!alive) { if (!r.ended) r.ended = now; } else if (r.ended && r.hook !== 'ended') r.ended = 0;
    }
    for (const [id, r] of this.live) {
      if (!seen.has(id) && !r.ended && (!r.pid || !sessions.alive(r.pid))) r.ended = now;
      if (r.ended && now - r.ended > ENDED_KEEP_MS) { this.live.delete(id); this.holds.delete(id); this.perms.delete(id); continue; }
      if (!r.ended && r.project) { try { this.follow(r); } catch {} }
    }
    for (const [id, p] of this.perms) if (now - p.at > PERM_MS) this.perms.delete(id);
    for (const [id, w] of this.watch) if (now - w.at > WATCH_FRESH_MS) this.watch.delete(id);
    this.updatePermitMarker();
    const view = JSON.stringify(this.view(now));
    if (view === this.sig) return false;
    this.sig = view;
    return true;
  },

  stateOf(r, now) {
    if (r.ended) return 'ended';
    const h = this.holds.get(r.session);
    if (h && !h.released) return 'listening';
    if (this.perms.has(r.session)) return 'waiting';
    // a hook event counts until the log moves on after it
    if ((r.hook === 'permission' || r.hook === 'input') && r.hookAt > r.activityAt) return 'waiting';
    if (r.hook === 'working' && r.hookAt > r.turnEndAt && now - r.hookAt < WORKING_MS) return 'working';
    if (r.hook === 'idle' && r.hookAt > r.activityAt) return 'idle';
    const endAt = Math.max(r.turnEndAt, r.hook === 'turn-end' ? r.hookAt : 0);
    if (endAt && endAt >= r.activityAt) return now - endAt < DONE_MS ? 'done' : now - endAt > IDLE_MS ? 'idle' : 'stopped';
    if (r.activityAt && now - r.activityAt < WORKING_MS) return 'working';
    return 'idle';
  },

  /** Name, card and avatar key of the agent that runs a session (the card it works on, else its agent type). */
  who(r) {
    for (const t of Object.values(this.state.tasks || {})) {
      if (t.status !== 'in_progress' || t.archived) continue;
      const w = (t.work || [])[(t.work || []).length - 1];
      if (w && !w.to && ((w.pid && w.pid === r.pid) || (w.session && r.session.startsWith(w.session)))) return { name: w.name || (t.assignee && t.assignee !== 'user' ? t.assignee : null) || r.agentType || 'Claude', card: t.id };
    }
    return { name: r.agentType || 'Claude', card: null };
  },

  view(now = Date.now()) {
    const out = [];
    for (const r of this.live.values()) {
      if (!r.project) continue;
      const w = this.who(r);
      const p = this.perms.get(r.session);
      const h = this.holds.get(r.session);
      const wt = this.watch.get(r.session);
      out.push({
        session: r.session, adapter: r.adapter, project: r.project, name: w.name, card: w.card, state: this.stateOf(r, now),
        since: r.activityAt ? new Date(r.activityAt).toISOString() : null, tool: r.tool, message: r.message,
        perm: p && !p.decision ? { id: p.id, tool: p.tool, toolName: p.toolName } : null,
        hold: h && !h.released ? { until: new Date(h.until).toISOString() } : null,
        permit: !!(wt && wt.permit),
      });
    }
    return out.sort((a, b) => a.project.localeCompare(b.project) || a.name.localeCompare(b.name) || a.session.localeCompare(b.session));
  },

  /** A hook told us something (Stop, UserPromptSubmit, Notification, SessionEnd, PermissionRequest). */
  event(e) {
    const id = sid(e && e.session);
    if (!id || !e.kind) return false;
    const r = this.record(id, { pid: e.pid, cwd: e.cwd, transcript: e.transcript, agentType: e.agentType });
    if (!r.project) return false;
    r.hook = e.kind; r.hookAt = Date.now();
    if (e.kind === 'working') { r.message = null; r.ended = 0; }
    if (e.kind === 'turn-end' && e.message) r.message = str(e.message, 200);
    if (e.kind === 'permission' || e.kind === 'input') r.message = str(e.message || (e.tool ? `${e.tool.name} ${e.tool.detail || ''}` : ''), 200).trim() || null;
    if (e.kind === 'ended') r.ended = Date.now();
    return true;
  },
};
