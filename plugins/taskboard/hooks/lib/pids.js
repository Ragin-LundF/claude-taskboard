'use strict';
/**
 * Process ids from the hook up to the Claude Code process (the board matches answers and cards by them).
 */
const { execFileSync } = require('child_process');

function ancestorPids() {
  const pids = [process.ppid];
  if (process.platform === 'win32') return pids;
  let cur = process.ppid;
  for (let i = 0; i < 5; i++) {
    try {
      const p = Number(execFileSync('ps', ['-o', 'ppid=', '-p', String(cur)], { encoding: 'utf8', timeout: 500 }).trim());
      if (!p || p <= 1) break;
      pids.push(p);
      cur = p;
    } catch { break; }
  }
  return pids;
}

module.exports = { ancestorPids };
