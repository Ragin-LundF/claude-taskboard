'use strict';
/**
 * Writes: operations (/api/op) and the handover to a newer session (/api/handover).
 * Every write needs the x-taskboard header (it forces a CORS preflight we never answer).
 */

const { ALLOWED_ORIGINS, BROWSER_OPS } = require('../../security');
const { VERSION, newer } = require('../../version');
const { readBody } = require('../body');

module.exports = [
  {
    method: 'POST', path: '/api/handover',
    async run(req, res) {
      // only other sessions hand over: a browser always sends an Origin
      if (req.headers['x-taskboard'] !== '1' || req.headers.origin) return this.json(res, 403, { error: 'forbidden' });
      const body = JSON.parse((await readBody(req)) || '{}');
      if (!this.keeper && !newer(body.version, VERSION)) return this.json(res, 409, { error: 'not newer' });
      this.json(res, 200, { ok: true });
      setImmediate(() => this.stepDown(body.version));
      return undefined;
    },
  },
  {
    method: 'POST', path: '/api/op',
    async run(req, res) {
      // CSRF guard: custom header forces a CORS preflight we never answer; Origin must be our own.
      if (req.headers['x-taskboard'] !== '1') return this.json(res, 403, { error: 'missing x-taskboard header' });
      if (req.headers.origin && !ALLOWED_ORIGINS.has(req.headers.origin)) return this.json(res, 403, { error: 'bad origin' });
      const body = await readBody(req);
      try {
        const { op, args } = JSON.parse(body || '{}');
        if (BROWSER_OPS.has(op) && !ALLOWED_ORIGINS.has(req.headers.origin || '')) return this.json(res, 403, { error: 'only the board page may do this' });
        return this.json(res, 200, { result: this.applyLocal(op, args) });
      } catch (e) {
        return this.json(res, 400, { error: e.message });
      }
    },
  },
];
