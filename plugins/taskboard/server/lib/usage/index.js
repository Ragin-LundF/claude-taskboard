'use strict';
/**
 * Token usage from Claude Code's local session transcripts
 * (~/.claude/projects/**\/*.jsonl). Files are read incrementally; only the
 * leader runs the scanner. Costs are API-list-price estimates — on a
 * subscription plan they show what the same usage would cost on the API.
 */

const { mixin } = require('../mixin');
const { loadPrices } = require('./prices');
const { transcriptRoots } = require('./files');

class UsageTracker {
  constructor() {
    this.files = new Map(); // file -> { offset, rest }
    this.entries = [];
    this.seen = new Set();
    this.projectCache = new Map();
    this.prices = loadPrices();
    this.version = 0;
    this.unknownModels = new Set();
    this.resetStats();
  }
}

mixin(UsageTracker, ...['./scan', './cost', './summary'].map((part) => require(part)));

module.exports = { UsageTracker, transcriptRoots };
