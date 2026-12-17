'use strict';
/**
 * GET /api/health: lets other sessions find the leader and its version (no state, no Origin check needed).
 */

const { APP_ID } = require('../../../config');
const { VERSION } = require('../../version');

module.exports = [
  {
    method: 'GET', path: '/api/health',
    run(req, res) {
      return this.json(res, 200, { app: APP_ID, pid: process.pid, rev: this.state.rev, version: VERSION, keeper: this.keeper });
    },
  },
];
