'use strict';
/**
 * Log lines on stderr (Claude Code keeps them out of the conversation).
 */

function log(...a) { process.stderr.write(`[taskboard ${process.pid}] ${a.join(' ')}\n`); }

module.exports = { log };
