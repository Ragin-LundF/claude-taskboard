'use strict';
/**
 * GET /api/events: server-sent events for open board pages (state, usage, presence).
 */

module.exports = [
  {
    method: 'GET', path: '/api/events',
    run(req, res) {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(`retry: 1000\nevent: state\ndata: ${JSON.stringify(this.publicState())}\n\n`);
      if (this.usageSummary) res.write(`event: usage\ndata: ${JSON.stringify(this.usageSummary)}\n\n`);
      this.clients.add(res);
      if (this.chat) { this.chat.setPresenceMarker(true); try { this.chat.refresh(); } catch {} res.write(`event: presence\ndata: ${this.chat.sig || '[]'}\n\n`); }
      const ping = setInterval(() => res.write(': ping\n\n'), 20000);
      req.on('close', () => { clearInterval(ping); this.clients.delete(res); if (!this.clients.size && this.chat) this.chat.setPresenceMarker(false); });
      return undefined;
    },
  },
];
