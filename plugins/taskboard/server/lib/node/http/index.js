'use strict';
/**
 * HTTP API of the leader: checks the Host header, then hands the request to the first matching route.
 * Routes live in routes/, one file per topic. Each route runs with `this` = the BoardNode.
 */

const { ALLOWED_HOSTS } = require('../security');

/** [{ method, path: '/x' | ['/a', '/b'] | /regex/, run(req, res, url, match) }], in the order they are tried. */
const ROUTES = [
  ...require('./routes/health'),
  ...require('./routes/page'),
  ...require('./routes/files'),
  ...require('./routes/state'),
  ...require('./routes/chat'),
  ...require('./routes/events'),
  ...require('./routes/write'),
];

function match(route, method, pathname) {
  if (route.method !== method) return null;
  if (route.path instanceof RegExp) return route.path.exec(pathname);
  return (Array.isArray(route.path) ? route.path : [route.path]).includes(pathname) ? [pathname] : null;
}

module.exports = {
  async handle(req, res) {
    if (!ALLOWED_HOSTS.has(req.headers.host || '')) { res.writeHead(403); return res.end('forbidden host'); }
    const url = new URL(req.url, this.url);
    // loading the page and operations count as activity (the keeper stops after a while without any)
    if ((req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) || (req.method === 'POST' && url.pathname === '/api/op')) this.lastActivity = Date.now();
    for (const route of ROUTES) {
      const m = match(route, req.method, url.pathname);
      if (m) return route.run.call(this, req, res, url, m);
    }
    res.writeHead(404);
    return res.end('not found');
  },

  json(res, status, obj) {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(obj));
  },
};
