#!/usr/bin/env node
'use strict';
/**
 * SessionStart hook: remembers which Claude process runs which session (one small local file),
 * so the board can show when a card's agent has stopped and count tokens per card.
 * Prints nothing, so it adds nothing to the model's context.
 */
const path = require('path');
const { claudePid, register } = require(path.join(__dirname, '..', 'server', 'lib', 'agents', 'sessions'));

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { raw += c; });
process.stdin.on('end', () => {
  try { const input = JSON.parse(raw || '{}'); register(input.session_id, claudePid(), input.cwd); } catch {}
  process.exit(0);
});
setTimeout(() => process.exit(0), 2000).unref();
