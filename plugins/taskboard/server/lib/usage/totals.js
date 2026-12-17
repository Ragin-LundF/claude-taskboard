'use strict';
/**
 * Time windows and sums for the usage summary.
 */

const RETAIN_MS = 35 * 24 * 3600 * 1000;

const BLOCK_MS = 5 * 3600 * 1000;

const ACTIVE_MS = 15 * 60 * 1000;

function localDay(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function zero() { return { cost: 0, tokens: 0, out: 0, messages: 0 }; }

function add(acc, e) { acc.cost += e.cost || 0; acc.tokens += e.tokens; acc.out += e.out; acc.messages++; }

module.exports = { RETAIN_MS, BLOCK_MS, ACTIVE_MS, localDay, zero, add };
