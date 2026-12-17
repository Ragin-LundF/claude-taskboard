'use strict';
/**
 * Live agent chat and presence (1.23). Runs in the leader only.
 *
 * - Presence: which Claude Code sessions in projects on the board run, and what they do
 *   (working, waiting for you, listening for a reply, finished their turn, idle, ended).
 *   Sources: session files (HOME/sessions), growth of the session log, and hook events.
 * - Chat: reads a session's log incrementally for the chat window.
 * - Replies: a Stop hook may hold the session while its chat window is open; permission prompts
 *   may be answered from the board when the user switched that on for the session.
 * Runtime only: nothing here is saved to board.json, and nothing reaches the model unless the
 * user writes a message.
 *
 * The class keeps only the fields; its methods live by topic in the files next to this one.
 */

const { mixin } = require('../mixin');
const { HOLD_SEC } = require('./timing');
const { lines } = require('./jsonl');

class ChatHub {
  constructor(node) {
    this.node = node;
    this.live = new Map();   // session → record
    this.watch = new Map();  // session → { at, permit }
    this.holds = new Map();  // session → { since, until, replies, released }
    this.perms = new Map();  // session → { id, tool, toolName, at, decision }
    this.sig = '';
    this.permitMarker = null;
    this.fileCache = new Map(); // session file → { mtime, data }
    this.projCache = new Map(); // cwd → { p, at }
  }

  get state() { return this.node.state; }
}

mixin(ChatHub, ...['./presence', './reader', './replies', './markers'].map((part) => require(part)));

module.exports = { ChatHub, HOLD_SEC, lines };
