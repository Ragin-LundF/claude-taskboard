'use strict';
/**
 * HTTP client for the leader's API (followers, hooks, keeper).
 */

const http = require('http');
const { HOST, PORT } = require('../config');

function request(method, urlPath, body, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : Buffer.from(JSON.stringify(body));
    const req = http.request({
      host: HOST, port: PORT, method, path: urlPath, timeout: timeoutMs,
      headers: { 'content-type': 'application/json', 'x-taskboard': '1', ...(data ? { 'content-length': data.length } : {}) },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null'); } catch { /* ignore */ }
        resolve({ status: res.statusCode, json });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

module.exports = { request };
