'use strict';
/**
 * Replies from the board: the chat window, held Stop hooks and permission prompts.
 */

const { sid, HOLD_SEC, str, WATCH_FRESH_MS } = require('./timing');

module.exports = {
  // ---------------------------------------------------------------- browser side

  watchOp(a) {
    const id = sid(a.session);
    if (!id) throw new Error('session is required');
    if (a.close) { this.watch.delete(id); const h = this.holds.get(id); if (h) h.released = true; const p = this.perms.get(id); if (p && !p.decision) this.perms.delete(id); }
    else this.watch.set(id, { at: Date.now(), permit: !!a.permit });
    this.updatePermitMarker();
    return { ok: true, holdSec: HOLD_SEC };
  },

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
  },

  release(a) {
    const h = this.holds.get(sid(a.session));
    if (h) h.released = true;
    return { ok: true };
  },

  permit(a) {
    const p = this.perms.get(sid(a.session));
    if (!p || p.id !== String(a.id)) throw new Error('This permission request is no longer waiting.');
    p.decision = a.allow ? 'allow' : 'deny';
    return { ok: true };
  },

  // ---------------------------------------------------------------- hook side

  watched(id) { const w = this.watch.get(id); return w && Date.now() - w.at < WATCH_FRESH_MS ? w : null; },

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
  },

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
  },

  permPoll(a) {
    const id = sid(a.session);
    const p = this.perms.get(id);
    if (!p || p.id !== String(a.id)) return { end: true };
    if (p.decision) { this.perms.delete(id); const r = this.live.get(id); if (r) { r.hook = 'working'; r.hookAt = Date.now(); } return { decision: p.decision }; }
    const w = this.watched(id);
    if (!w || !w.permit || a.done) { this.perms.delete(id); return { end: true }; }
    return {};
  },
};
