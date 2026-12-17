'use strict';
/**
 * Read-only views of project files: a card's spec section and git diffs.
 */

const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const { worktreeMain } = require('../config');

module.exports = {
  /** The card's spec section, read from the project (GET /api/spec). */
  readSpec(t) {
    if (!t || !t.spec) return { error: 'This card has no spec link.' };
    const [rel, anchor] = t.spec.split('#');
    const root = path.resolve(t.project);
    const file = path.resolve(root, rel);
    if (!file.startsWith(root + path.sep)) return { error: 'The spec must be inside the project.' };
    if (!/\.(md|markdown|txt)$/i.test(file)) return { error: 'Only .md and .txt specs are shown.' };
    let text;
    try { const st = fs.statSync(file); if (st.size > 300000) return { error: 'The spec file is larger than 300 KB.' }; text = fs.readFileSync(file, 'utf8'); } catch { return { error: `Spec not found: ${rel}` }; }
    if (!anchor) return { file: rel, text };
    const slug = (x) => x.toLowerCase().trim().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, '-');
    const lines = text.split('\n'); let start = -1; let level = 0;
    for (let i = 0; i < lines.length; i++) {
      const m = /^(#{1,6})\s+(.*)$/.exec(lines[i]);
      if (!m) continue;
      if (start < 0 && (slug(m[2]) === slug(anchor) || m[2].trim().toLowerCase() === anchor.trim().toLowerCase())) { start = i; level = m[1].length; continue; }
      if (start >= 0 && m[1].length <= level) return { file: rel, anchor, text: lines.slice(start, i).join('\n') };
    }
    return start >= 0 ? { file: rel, anchor, text: lines.slice(start).join('\n') } : { file: rel, anchor, error: `Heading "${anchor}" not found in ${rel}` };
  },

  /** git diff against HEAD for one file of a card (GET /api/diff). Read-only, short timeout. */
  readDiff(t, file) {
    return new Promise((resolve) => {
      const entry = t && file ? [...(t.files || [])].reverse().find((f) => f.path === file) : null;
      if (!entry) return resolve({ error: 'This file is not part of the card.' });
      // a file an agent changed in its own worktree of the project: diff it there
      const root = entry.root && worktreeMain(entry.root) === path.resolve(t.project) ? path.resolve(entry.root) : path.resolve(t.project);
      const abs = path.resolve(root, file);
      if (!abs.startsWith(root + path.sep)) return resolve({ error: 'The file must be inside the project.' });
      const opts = { cwd: root, timeout: 3000, maxBuffer: 400000 };
      execFile('git', ['diff', 'HEAD', '--', file], opts, (err, out) => {
        if (err && /not a git repository/i.test(String(err.message))) return resolve({ error: 'The project is not a git repository.' });
        if (out && out.trim()) return resolve({ diff: out });
        execFile('git', ['status', '--porcelain', '--', file], opts, (e2, st) => {
          if (st && /^\?\?/.test(st)) {
            try { const body = fs.readFileSync(abs, 'utf8').slice(0, 400000); return resolve({ diff: `new file (not in git yet): ${file}\n` + body.split('\n').map((l) => `+${l}`).join('\n'), added: true }); } catch { return resolve({ error: 'The file can no longer be read.' }); }
          }
          resolve({ diff: '', note: fs.existsSync(abs) ? 'No changes against the last commit.' : 'The file was deleted.' });
        });
      });
    });
  },
};
