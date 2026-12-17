'use strict';
/**
 * GET /api/chat: a session's conversation, read from its transcript (1.23). Writes go through /api/op.
 */

module.exports = [
  {
    method: 'GET', path: '/api/chat',
    run(req, res, url) {
      if (!this.chat) return this.json(res, 503, { error: 'not the leader' });
      try { return this.json(res, 200, this.chat.read(url.searchParams.get('session'), url.searchParams.get('after'))); } catch (e) { return this.json(res, 400, { error: e.message }); }
    },
  },
];
