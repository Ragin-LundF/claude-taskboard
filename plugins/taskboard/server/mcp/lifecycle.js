'use strict';
/**
 * Shutdown: when the session ends, save, close the board and, if this session led the board,
 * start the keeper that serves it a while longer (no tokens involved).
 */

const path = require('path');
const { spawn } = require('child_process');

function createShutdown({ node, waiter }) {
  let shuttingDown = false;
  return async function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    await waiter.endActive();
    const wasLeader = node.role === 'leader';
    node.shutdown();
    // keep the board alive for a while after the last session (no tokens involved); TASKBOARD_LINGER_MIN=0 turns it off
    if (wasLeader && Number(process.env.TASKBOARD_LINGER_MIN ?? 30) > 0) {
      try {
        spawn(process.execPath, [path.join(__dirname, '..', 'keeper.js')], { detached: true, stdio: 'ignore', env: process.env }).unref();
      } catch { /* best effort */ }
    }
    process.exit(0);
  };
}

module.exports = { createShutdown };
