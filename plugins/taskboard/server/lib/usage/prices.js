'use strict';
/**
 * Token prices (USD per million tokens); ~/.claude/taskboard/pricing.json can add its own.
 */

const fs = require('fs');
const path = require('path');
const { HOME } = require('../config');

// USD per million tokens. cw = 5-minute cache write; 1-hour cache writes cost 2x input.
const DEFAULT_PRICES = [
  { match: 'opus-5-5', in: 4, out: 20, cr: 0.20, cw: 5 },
  { match: 'sonnet-5-5', in: 2, out: 10, cr: 0.10, cw: 2.5 },
  { match: 'haiku-5-5', in: 0.10, out: 0.50, cr: 0.01, cw: 0.125, longContext: { above: 100000, in: 0.50, out: 2.50, cr: 0.05, cw: 0.625 } },
  { match: 'fable', in: 8, out: 40, cr: 0.80, cw: 10 },
  { match: 'mythos', in: 8, out: 40, cr: 0.80, cw: 10 },
  { match: 'opus-5', in: 5, out: 25, cr: 0.50, cw: 6.25 },
  { match: 'sonnet-5', in: 2, out: 10, cr: 0.20, cw: 2.5 },
  { match: 'opus-4', in: 5, out: 25, cr: 0.50, cw: 6.25 },
  { match: 'sonnet-4', in: 3, out: 15, cr: 0.30, cw: 3.75 },
  { match: 'haiku-4', in: 1, out: 5, cr: 0.10, cw: 1.25 },
];

function loadPrices() {
  try {
    const custom = JSON.parse(fs.readFileSync(path.join(HOME, 'pricing.json'), 'utf8'));
    if (Array.isArray(custom)) return [...custom, ...DEFAULT_PRICES];
  } catch { /* no override */ }
  return DEFAULT_PRICES;
}

module.exports = { DEFAULT_PRICES, loadPrices };
