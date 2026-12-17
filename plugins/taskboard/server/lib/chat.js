'use strict';
/**
 * Live agent chat and presence (1.23). Runs in the leader only.
 *
 * - Presence: which Claude Code sessions in projects on the board run, and what they do
 *   (working, waiting for you, listening for a reply, finished their turn, idle, ended).
 *   Sources: session files (HOME/sessions), growth of the session log, and hook events.
 * - Chat: reads a session's log incrementally for the chat window.
 * - Replies: a Stop hook may hold the session while its chat window is open; permission prompts
 *   may be answered from the board when the user switched that on for the session.
 * Runtime only: nothing here is saved to board.json, and nothing reaches the model unless the
 * user writes a message.
 */
const fs = require('fs');
const path = require('path');
const { HOME, detectProject, worktreeMain } = require('./config');
const sessions = require('./sessions');
const agents = require('./agents');

const WATCH_FRESH_MS = 20000;      // a chat window sends a heartbeat every 8 s
const WORKING_MS = 90000;          // log grew within this time → working
const DONE_MS = 8000;              // "finished its turn" bubble
const IDLE_MS = 3 * 60000;         // after this, a stopped agent dozes
const ENDED_KEEP_MS = 60000;
const PERM_MS = 65000;
const HOLD_SEC = Math.min(600, Math.max(30, Number(process.env.TASKBOARD_CHAT_HOLD_SEC || 300)));
const TAIL_BYTES = 400000;
const READ_MAX = 1000000;

const sid = (s) => String(s || '').replace(/[^\w-]/g, '').slice(0, 80);
const str = (v, n) => String(v == null ? '' : v).slice(0, n);

function readRange(file, start, end) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(Math.max(0, end - start));
    fs.readSync(fd, buf, 0, buf.length, start);
    return buf;
  } finally { fs.closeSync(fd); }
}

/** Complete JSON lines in buf (a trailing partial line is left for later); bytes consumed. */
function lines(buf, skipFirst) {
  let from = 0;
  if (skipFirst) { const nl = buf.indexOf(10); from = nl < 0 ? buf.length : nl + 1; }
  const last = buf.lastIndexOf(10);
  if (last < from) return { list: [], used: from };
  const out = [];
  for (const l of buf.slice(from, last).toString('utf8').split('\n')) {
    if (!l.trim()) continue;
    try { out.push(JSON.parse(l)); } catch { /* partial or broken line */ }
  }
  return { list: out, used: last + 1 };
}

class ChatHub {
  constructor(node) {
    this.node = node;
    this.live = new Map();   // session → record
    this.watch = new Map();  // session → { at, permit }
    this.holds = new Map();  // session → { since, until, replies, released }
    this.perms = new Map();  // session → { id, tool, toolName, at, decision }
    this.sig = '';
    this.permitMarker = null;
    this.fileCache = new Map(); // session file → { mtime, data }
    this.projCache = new Map(); // cwd → { p, at }
  }

  get state() { return this.node.state; }

  /** The board project a folder belongs to (the folder itself, a parent, or the main repo of a worktree), else null. */
  projectOf(cwd) {
    if (!cwd || !this.state) return null;
    const c = this.projCache.get(cwd);
    if (c && Date.now() - c.at < 30000 && (c.p == null || (this.state.projects || {})[c.p])) return c.p;
    const p = this.findProject(cwd);
    if (this.projCache.size > 500) this.projCache.clear();
    this.projCache.set(cwd, { p, at: Date.now() });
    return p;
  }

  findProject(cwd) {
    const projects = this.state.projects || {};
    const p = detectProject(cwd).path;
    if (projects[p]) return p;
    const main = worktreeMain(p);
    if (main && projects[main]) return main;
    const abs = path.resolve(cwd);
    return Object.keys(projects).find((k) => abs === k || abs.startsWith(k + path.sep)) || null;
  }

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
  }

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
  }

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
  }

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
  }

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
  }

  /** Name, card and avatar key of the agent that runs a session (the card it works on, else its agent type). */
  who(r) {
    for (const t of Object.values(this.state.tasks || {})) {
      if (t.status !== 'in_progress' || t.archived) continue;
      const w = (t.work || [])[t.work.length - 1];
      if (w && !w.to && ((w.pid && w.pid === r.pid) || (w.session && r.session.startsWith(w.session)))) return { name: w.name || (t.assignee && t.assignee !== 'user' ? t.assignee : null) || r.agentType || 'Claude', card: t.id };
    }
    return { name: r.agentType || 'Claude', card: null };
  }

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
  }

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
  }

  /** A chat item list from the session's log, from byte `after` (0 = the last ~400 KB). */
  read(session, after) {
    const id = sid(session);
    let r = this.live.get(id);
    if (!r) {
      const d = this.diskSessions().find((x) => sid(x.sessionId) === id);
      if (!d || !this.projectOf(d.cwd)) return { error: 'This session is not in a project on the board.' };
      r = { session: id, adapter: 'claude', project: this.projectOf(d.cwd) };
    }
    if (!r.project) return { error: 'This session is not in a project on the board.' };
    const ad = agents.get(r.adapter);
    const file = ad.transcriptFor(id, r.hint);
    if (!file) return { items: [], next: 0, size: 0, missing: true };
    const size = fs.statSync(file).size;
    let start = Number(after) || 0;
    if (start > size || start < 0) start = 0;
    const first = !start;
    if (first) start = Math.max(0, size - TAIL_BYTES);
    const end = Math.min(size, start + READ_MAX);
    const { list, used } = lines(readRange(file, start, end), first && start > 0);
    const items = [];
    for (const j of list) items.push(...ad.parseLine(j));
    return { items, next: start + used, size, cut: first && start > 0, reset: !first && Number(after) > size };
  }

  // ---------------------------------------------------------------- browser side

  watchOp(a) {
    const id = sid(a.session);
    if (!id) throw new Error('session is required');
    if (a.close) { this.watch.delete(id); const h = this.holds.get(id); if (h) h.released = true; const p = this.perms.get(id); if (p && !p.decision) this.perms.delete(id); }
    else this.watch.set(id, { at: Date.now(), permit: !!a.permit });
    this.updatePermitMarker();
    return { ok: true, holdSec: HOLD_SEC };
  }

  /** The user writes in the chat: the held session gets it at once, otherwise it goes out like "Message to …". */
  send(a) {
    const id = sid(a.session);
    const text = str(a.text, 4000).trim();
    if (!text) throw new Error('message text is required');
    const r = this.live.get(id);
    if (!r || !r.project) throw new Error('This session is not running in a project on the board.');
    const h = this.holds.get(id);
    if (h && !h.released) { h.replies.push(text); return { via: 'reply' }; }
    const st = this.stateOf(r, Date.now());
    const w = this.who(r);
    this.node.applyLocal('sendMessage', { project: r.project, to: w.name, taskId: w.card, session: id, pid: r.pid, kind: 'chat', text });
    return { via: st === 'working' || st === 'waiting' ? 'next-step' : 'next-prompt' };
  }

  release(a) {
    const h = this.holds.get(sid(a.session));
    if (h) h.released = true;
    return { ok: true };
  }

  permit(a) {
    const p = this.perms.get(sid(a.session));
    if (!p || p.id !== String(a.id)) throw new Error('This permission request is no longer waiting.');
    p.decision = a.allow ? 'allow' : 'deny';
    return { ok: true };
  }

  // ---------------------------------------------------------------- hook side

  watched(id) { const w = this.watch.get(id); return w && Date.now() - w.at < WATCH_FRESH_MS ? w : null; }

  /** Stop hook: should it wait for a reply, and has one come? */
  holdPoll(a) {
    const id = sid(a.session);
    const now = Date.now();
    let h = this.holds.get(id);
    if (a.first) {
      if (!this.watched(id)) return { go: 'end' };
      const r = this.record(id, { pid: a.pid, cwd: a.cwd, transcript: a.transcript });
      if (!r.project) return { go: 'end' };
      h = { since: now, until: now + HOLD_SEC * 1000, replies: [], released: false };
      this.holds.set(id, h);
      return { go: 'wait', sec: HOLD_SEC };
    }
    if (!h) return { go: 'end' };
    if (h.replies.length) { this.holds.delete(id); return { go: 'text', text: h.replies.join('\n\n') }; }
    if (h.released || now > h.until || !this.watched(id)) { this.holds.delete(id); return { go: 'end' }; }
    return { go: 'wait' };
  }

  /** PermissionRequest hook: may the board answer, and has the user answered? */
  permAsk(a) {
    const id = sid(a.session);
    const w = this.watched(id);
    if (!w || !w.permit) return { wait: false };
    const r = this.record(id, { pid: a.pid, cwd: a.cwd, transcript: a.transcript });
    if (!r.project) return { wait: false };
    const reqId = `P-${Date.now().toString(36)}`;
    this.perms.set(id, { id: reqId, tool: a.tool || null, toolName: str(a.toolName, 80) || null, at: Date.now(), decision: null });
    r.hook = 'permission'; r.hookAt = Date.now(); r.message = a.tool ? str(`${a.tool.name} ${a.tool.detail || ''}`, 200).trim() : null;
    return { wait: true, id: reqId, sec: 60 };
  }

  permPoll(a) {
    const id = sid(a.session);
    const p = this.perms.get(id);
    if (!p || p.id !== String(a.id)) return { end: true };
    if (p.decision) { this.perms.delete(id); const r = this.live.get(id); if (r) { r.hook = 'working'; r.hookAt = Date.now(); } return { decision: p.decision }; }
    const w = this.watched(id);
    if (!w || !w.permit || a.done) { this.perms.delete(id); return { end: true }; }
    return {};
  }

  // ---------------------------------------------------------------- marker files for the hooks

  /** .presence-on exists while a board page is open: only then do the presence hooks run. */
  setPresenceMarker(on) {
    const f = path.join(HOME, '.presence-on');
    try {
      if (on) { if (!fs.existsSync(f)) { fs.mkdirSync(HOME, { recursive: true }); fs.writeFileSync(f, String(process.pid)); } }
      else if (fs.existsSync(f)) fs.unlinkSync(f);
    } catch {}
  }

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
  }

  stop() { this.setPresenceMarker(false); this.permitMarker = null; this.watch.clear(); this.updatePermitMarker(); for (const h of this.holds.values()) h.released = true; }
}

module.exports = { ChatHub, HOLD_SEC, lines };
