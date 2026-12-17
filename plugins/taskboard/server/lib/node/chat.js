'use strict';
/**
 * Agent presence and chat operations (1.23, runtime only, never in board.json).
 */

const { log } = require('./log');

module.exports = {
  /** 1.23: agent presence goes out on its own event (it changes more often than the board). */
  tickPresence(force) {
    if (!this.chat) return;
    let changed = false;
    try { changed = this.chat.refresh(); } catch (e) { log('presence failed', e.message); }
    if (!changed && !force) return;
    const payload = `event: presence\ndata: ${this.chat.sig || '[]'}\n\n`;
    for (const res of this.clients) res.write(payload);
  },

  /** 1.23: chat and presence operations (runtime only, never in board.json). */
  chatOp(op, args) {
    const a = args || {};
    if (!this.chat) throw new Error('The chat runs on the board leader only');
    let r;
    if (op === 'presenceEvent') r = { ok: this.chat.event(a) };
    else if (op === 'chatHold') r = this.chat.holdPoll(a);
    else if (op === 'permAsk') r = this.chat.permAsk(a);
    else if (op === 'permPoll') r = this.chat.permPoll(a);
    else if (op === 'chatWatch') r = this.chat.watchOp(a);
    else if (op === 'chatSend') r = this.chat.send(a);
    else if (op === 'chatRelease') r = this.chat.release(a);
    else if (op === 'chatPermit') r = this.chat.permit(a);
    if (op !== 'permPoll' && !(op === 'chatHold' && r && r.go === 'wait' && !a.first)) setImmediate(() => this.tickPresence());
    return r;
  },
};
