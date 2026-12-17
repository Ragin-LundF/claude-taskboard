'use strict';
/**
 * Small things the MCP server does on the machine: open the browser, keep the status line bridge current.
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { HOME } = require('../lib/config');

/** Keep the installed status line bridge (~/.claude/taskboard/statusline.js) in sync after plugin updates. */
function refreshStatuslineBridge() {
  try {
    const target = path.join(HOME, 'statusline.js');
    if (!fs.existsSync(target)) return;
    const src = path.join(__dirname, '..', '..', 'scripts', 'statusline.js');
    if (fs.readFileSync(src, 'utf8') !== fs.readFileSync(target, 'utf8')) fs.copyFileSync(src, target);
  } catch { /* ignore */ }
}

function openBrowser(url) {
  const cmd = process.platform === 'darwin' ? ['open', [url]]
    : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
      : ['xdg-open', [url]];
  try { spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore' }).unref(); } catch { /* ignore */ }
}

module.exports = { refreshStatuslineBridge, openBrowser };
