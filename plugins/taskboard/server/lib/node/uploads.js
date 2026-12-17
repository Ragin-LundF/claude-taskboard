'use strict';
/**
 * Attachments the user uploads, and serving them back.
 */

const fs = require('fs');
const attachments = require('../project/attachments');

module.exports = {
  /** A file the user attached (POST /api/upload): stored in the project, remembered so it can be removed before sending. */
  storeUpload(project, name, buf) {
    if (!project || !this.state.projects[project]) throw new Error('Project not found on the board');
    const f = attachments.store(project, name, buf);
    this.uploads = this.uploads || new Set();
    this.uploads.add(f.path);
    return f;
  },

  /** Remove an attachment before sending: only a file this server wrote and no answer or note refers to. */
  dropUpload(a) {
    const p = a && a.project;
    if (!p || !this.state.projects[p]) throw new Error('Project not found on the board');
    const f = attachments.resolve(p, a.path);
    if (!f || !(this.uploads && this.uploads.has(f.path))) return { removed: false };
    const used = [...Object.values(this.state.questions || {}), ...Object.values(this.state.notes || {})].some((x) => (x.attachments || []).some((y) => y.path === f.path));
    if (used) return { removed: false };
    try { fs.unlinkSync(f.path); } catch { return { removed: false }; }
    this.uploads.delete(f.path);
    return { removed: true };
  },

  /** GET /api/file: an attachment of a project on the board, inline, with no way to run scripts. */
  serveFile(res, project, rel) {
    const f = project && this.state.projects[project] ? attachments.resolve(project, rel) : null;
    if (!f) { res.writeHead(404); return res.end('not found'); }
    const text = /^text\/|json/.test(f.type);
    res.writeHead(200, {
      'content-type': text ? 'text/plain; charset=utf-8' : f.type, 'content-length': f.size, 'cache-control': 'private, max-age=3600',
      'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin', 'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      'content-disposition': `inline; filename="${f.name.replace(/"/g, '')}"`,
    });
    return fs.createReadStream(f.path).pipe(res);
  },
};
