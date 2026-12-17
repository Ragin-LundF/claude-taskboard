'use strict';
/**
 * Agent adapters (1.23). The chat window and the pets talk to an adapter, never to one agent's
 * file format. Claude Code is the only one today; Codex would be added here as a second adapter
 * (its sessions are JSONL under ~/.codex/sessions, its hooks have their own names).
 */
const claude = require('./claude');

const ADAPTERS = { [claude.id]: claude };
const get = (id) => ADAPTERS[id] || claude;

module.exports = { ADAPTERS, get, claude };
