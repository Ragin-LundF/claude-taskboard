'use strict';
/**
 * GET /: the board page (never framed), and its style sheets and script modules under /ui/css/ and /ui/js/.
 */

const fs = require('fs');
const path = require('path');

const UI_DIR = path.join(__dirname, '..', '..', '..', '..', '..', 'ui');
const UI_FILE = path.join(UI_DIR, 'index.html');
const TYPES = { css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8' };

module.exports = [
  {
    method: 'GET', path: ['/', '/index.html'],
    run(req, res) {
      const html = fs.readFileSync(UI_FILE);
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY' });
      return res.end(html);
    },
  },
  {
    // plain names only (no dots or slashes), so nothing outside ui/css and ui/js can be read
    method: 'GET', path: /^\/ui\/(css|js)\/([a-z0-9-]+)\.(css|js)$/,
    run(req, res, url, m) {
      if (m[1] !== m[3]) { res.writeHead(404); return res.end('not found'); }
      let body;
      try { body = fs.readFileSync(path.join(UI_DIR, m[1], `${m[2]}.${m[3]}`)); } catch { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'content-type': TYPES[m[3]], 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      return res.end(body);
    },
  },
];
