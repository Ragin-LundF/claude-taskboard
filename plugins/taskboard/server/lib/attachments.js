'use strict';
/**
 * Files the user attaches to answers and notes (1.20). They are stored in the project the answer
 * belongs to, so agents can open them with Read:
 *   <project>/.taskboard/attachments/<YYYY-MM-DD>/<HHMMSS>-<hex>-<name>
 * The folder ignores itself in git (.taskboard/.gitignore with "*", written once if missing).
 * Files are written only on the user's upload, never over an existing file, never through a link.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_FILES = 5;
const TYPES = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf',
  txt: 'text/plain', md: 'text/markdown', log: 'text/plain', json: 'application/json', csv: 'text/csv',
};
const TEXT = new Set(['txt', 'md', 'log', 'json', 'csv']);

const extOf = (name) => (/\.([a-z0-9]{1,5})$/i.exec(String(name || '')) || [])[1]?.toLowerCase() || '';

/** Does the content match the extension? Magic bytes for images and PDF, clean UTF-8 for text. */
function contentOk(ext, buf) {
  const starts = (...b) => b.every((x, i) => buf[i] === x);
  switch (ext) {
    case 'png': return starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    case 'jpg': case 'jpeg': return starts(0xff, 0xd8, 0xff);
    case 'gif': return buf.slice(0, 6).toString('latin1') === 'GIF87a' || buf.slice(0, 6).toString('latin1') === 'GIF89a';
    case 'webp': return buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP';
    case 'pdf': return buf.slice(0, 5).toString('latin1') === '%PDF-';
    default:
      if (!TEXT.has(ext) || buf.includes(0)) return false;
      try { new TextDecoder('utf-8', { fatal: true }).decode(buf); return true; } catch { return false; }
  }
}

/** File name reduced to safe characters, extension kept. */
function safeName(name) {
  const ext = extOf(name);
  let base = path.basename(String(name || '')).replace(/\.[^.]*$/, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[.-]+|-+$/g, '').slice(0, 50);
  if (!base) base = 'file';
  return `${base}.${ext}`;
}

/** The project's real path and its attachments root; throws if anything on the way is a link or not a folder. */
function roots(project) {
  if (!project || !path.isAbsolute(project)) throw new Error('Project not found on the board');
  let real;
  try { real = fs.realpathSync(project); } catch { throw new Error('The project folder was not found'); }
  if (!fs.statSync(real).isDirectory()) throw new Error('The project folder was not found');
  return { real, tb: path.join(real, '.taskboard'), att: path.join(real, '.taskboard', 'attachments') };
}

/** Make a folder below the project (one level at a time), refusing links and files in the way. */
function ensureDir(dir) {
  try {
    const st = fs.lstatSync(dir);
    if (st.isSymbolicLink() || !st.isDirectory()) throw new Error(`${path.basename(dir)} in the project is not a plain folder`);
    return;
  } catch (e) { if (e.code !== 'ENOENT') throw e; }
  fs.mkdirSync(dir);
}

/** Store one uploaded file. Returns { path, rel, name, size, type }. */
function store(project, name, buf, when = new Date()) {
  const ext = extOf(name);
  if (!TYPES[ext]) throw new Error('This file type is not supported. Use images (PNG, JPG, GIF, WebP), PDF or text files (txt, md, log, json, csv).');
  if (!buf || !buf.length) throw new Error('The file is empty');
  if (buf.length > MAX_BYTES) throw new Error('The file is larger than 10 MB');
  if (!contentOk(ext, buf)) throw new Error(`The file content does not match .${ext}`);
  const r = roots(project);
  ensureDir(r.tb);
  try { fs.writeFileSync(path.join(r.tb, '.gitignore'), '# written by the taskboard: attachments stay out of git\n*\n', { flag: 'wx' }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
  ensureDir(r.att);
  const pad = (n) => String(n).padStart(2, '0');
  const day = `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}`;
  const dir = path.join(r.att, day);
  ensureDir(dir);
  const file = path.join(dir, `${pad(when.getHours())}${pad(when.getMinutes())}${pad(when.getSeconds())}-${crypto.randomBytes(2).toString('hex')}-${safeName(name)}`);
  fs.writeFileSync(file, buf, { flag: 'wx' }); // never over an existing file
  return { path: file, rel: path.relative(r.real, file).split(path.sep).join('/'), name: safeName(name), size: buf.length, type: TYPES[ext] };
}

/** Resolve a stored attachment (absolute path or path in the project); null if it is not a file in the attachments folder. */
function resolve(project, p) {
  let r;
  try { r = roots(project); } catch { return null; }
  if (typeof p !== 'string' || !p || p.includes('\0')) return null;
  const abs = path.isAbsolute(p) ? path.resolve(p) : path.resolve(r.real, p);
  let real;
  try { real = fs.realpathSync(abs); } catch { return null; }
  if (!real.startsWith(r.att + path.sep)) return null;
  const ext = extOf(real);
  if (!TYPES[ext]) return null;
  let st;
  try { st = fs.statSync(real); } catch { return null; }
  if (!st.isFile()) return null;
  return { path: real, rel: path.relative(r.real, real).split(path.sep).join('/'), name: path.basename(real).replace(/^\d{6}-[0-9a-f]{4}-/, ''), size: st.size, type: TYPES[ext] };
}

/** Check the attachments an answer or note names; returns the clean list or throws. */
function check(project, list) {
  if (list == null) return [];
  if (!Array.isArray(list)) throw new Error('attachments must be a list');
  if (list.length > MAX_FILES) throw new Error(`At most ${MAX_FILES} files can be attached`);
  return list.map((f) => {
    const hit = resolve(project, f && (f.path || f.rel || (typeof f === 'string' ? f : '')));
    if (!hit) throw new Error(`Attachment not found: ${(f && f.name) || 'file'}`);
    return hit;
  });
}

module.exports = { store, resolve, check, contentOk, safeName, MAX_BYTES, MAX_FILES, TYPES };
