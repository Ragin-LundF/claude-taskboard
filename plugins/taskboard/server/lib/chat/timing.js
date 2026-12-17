'use strict';
/**
 * Time limits of presence, chat holds and permission prompts, and small text helpers.
 */

const WATCH_FRESH_MS = 20000;

      // a chat window sends a heartbeat every 8 s
const WORKING_MS = 90000;

          // log grew within this time → working
const DONE_MS = 8000;

              // "finished its turn" bubble
const IDLE_MS = 3 * 60000;

         // after this, a stopped agent dozes
const ENDED_KEEP_MS = 60000;

const PERM_MS = 65000;

const HOLD_SEC = Math.min(600, Math.max(30, Number(process.env.TASKBOARD_CHAT_HOLD_SEC || 300)));

const TAIL_BYTES = 400000;

const READ_MAX = 1000000;

const sid = (s) => String(s || '').replace(/[^\w-]/g, '').slice(0, 80);

const str = (v, n) => String(v == null ? '' : v).slice(0, n);

module.exports = { WATCH_FRESH_MS, WORKING_MS, DONE_MS, IDLE_MS, ENDED_KEEP_MS, PERM_MS, HOLD_SEC, TAIL_BYTES, READ_MAX, sid, str };
