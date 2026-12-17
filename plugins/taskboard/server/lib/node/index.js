'use strict';
/**
 * One BoardNode runs inside every Claude Code session (as part of the MCP server).
 * Exactly one node per machine wins the port and becomes the LEADER: it owns the
 * state, persists it and serves the web UI. All other nodes are FOLLOWERS and
 * forward operations to the leader. When the leader's session ends, the next
 * follower that notices takes over the port and reloads the state from disk.
 *
 * The class keeps only the fields; its methods live by topic in the files next to this one.
 */

const { PORT } = require('../config');
const { mixin } = require('../mixin');
const { request } = require('./client');
const { VERSION } = require('./version');

class BoardNode {
  /** opts.keeper: this process only keeps the board alive after the last session ended. */
  constructor(opts = {}) {
    this.keeper = !!opts.keeper;
    this.lastActivity = Date.now();
    this.role = 'starting'; // leader | follower | conflict
    this.server = null;
    this.state = null;
    this.clients = new Set();
    this.saveTimer = null;
    this.watchTimer = null;
    this.conflict = null;
    this.usage = null;
    this.startedAt = Date.now();
    this.usageSummary = null;
    this.usageTimer = null;
  }

  get url() { return `http://localhost:${PORT}`; }
}

mixin(BoardNode, ...['./leader', './store', './ops', './chat', './usage', './derived', './markers', './view', './git', './writers', './uploads', './reader', './http'].map((part) => require(part)));

module.exports = { BoardNode, request, VERSION };
