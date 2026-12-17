'use strict';
/**
 * Read-only board state and token usage.
 */

module.exports = [
  {
    method: 'GET', path: '/api/state',
    run(req, res) { return this.json(res, 200, this.publicState()); },
  },
  {
    method: 'GET', path: '/api/usage',
    run(req, res) { return this.json(res, 200, this.usageSummary || { hasData: false, pending: true }); },
  },
];
