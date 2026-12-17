'use strict';
/**
 * Who may call what: allowed Host headers and Origins, and the chat operations only the
 * board page or the hooks may call.
 */

const { PORT } = require('../config');

const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);

const ALLOWED_ORIGINS = new Set([`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`]);

// 1.23: chat ops only the board page may call (our own Origin required, so no local script can answer a permission prompt)
const BROWSER_OPS = new Set(['chatWatch', 'chatSend', 'chatRelease', 'chatPermit']);

// 1.23: chat ops the hooks call
const HOOK_OPS = new Set(['presenceEvent', 'chatHold', 'permAsk', 'permPoll']);

module.exports = { ALLOWED_HOSTS, ALLOWED_ORIGINS, BROWSER_OPS, HOOK_OPS };
