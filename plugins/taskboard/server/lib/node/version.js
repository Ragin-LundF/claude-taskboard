'use strict';
/**
 * The plugin version this server runs, and version comparison for the board handover.
 */

const VERSION = (() => { try { return require('../../../.claude-plugin/plugin.json').version; } catch { return '0.0.0'; } })();

function newer(a, b) {
  const pa = String(a || '0').split('.').map(Number);
  const pb = String(b || '0').split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
}

module.exports = { VERSION, newer };
