'use strict';
/**
 * Files: agent avatars, a card's spec section and diffs, attachments (download and upload).
 */

const attachments = require('../../../project/attachments');
const { ALLOWED_ORIGINS } = require('../../security');
const { readRaw } = require('../body');

const taskOf = (node, url) => node.state.tasks[String(url.searchParams.get('task') || '').toUpperCase()];

module.exports = [
  {
    method: 'GET', path: /^\/api\/avatar\/([0-9a-f]{16})\.svg$/,
    run(req, res, url, av) {
      const svg = this.avatars && this.avatars.read(av[1]);
      if (!svg) { res.writeHead(404); return res.end(); }
      // shown via <img>, where SVG scripts never run; the CSP blocks them when opened directly too
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox" });
      return res.end(svg);
    },
  },
  {
    method: 'GET', path: '/api/spec',
    run(req, res, url) { return this.json(res, 200, this.readSpec(taskOf(this, url))); },
  },
  {
    method: 'GET', path: '/api/diff',
    async run(req, res, url) { return this.json(res, 200, await this.readDiff(taskOf(this, url), url.searchParams.get('file'))); },
  },
  {
    method: 'GET', path: '/api/file',
    run(req, res, url) { return this.serveFile(res, url.searchParams.get('project'), url.searchParams.get('rel')); },
  },
  {
    method: 'POST', path: '/api/upload',
    async run(req, res, url) {
      // only the board page uploads: header and our own Origin are both required
      if (req.headers['x-taskboard'] !== '1' || !ALLOWED_ORIGINS.has(req.headers.origin || '')) return this.json(res, 403, { error: 'forbidden' });
      try {
        const buf = await readRaw(req, attachments.MAX_BYTES);
        return this.json(res, 200, { result: this.storeUpload(url.searchParams.get('project'), url.searchParams.get('name'), buf) });
      } catch (e) {
        return this.json(res, e.tooLarge ? 413 : 400, { error: e.message });
      }
    },
  },
];
