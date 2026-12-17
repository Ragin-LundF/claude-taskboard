'use strict';
/**
 * Agent avatars: an agent definition (.claude/agents/<name>.md) may name an SVG in its
 * frontmatter, e.g. `avatar: bob.svg`. The board shows it instead of the initials circle
 * on cards assigned to that agent.
 *
 * Looked up in: ~/.claude/agents (and CLAUDE_CONFIG_DIR/agents), <project>/.claude/agents for
 * every project on the board, and agents of installed plugins. A project's agent wins over a
 * user or plugin agent with the same name.
 *
 * Only .svg files named by an agent definition are ever served, by an opaque id, never by path.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const MAX_SVG = 5 * 1024 * 1024; // SVGs with an embedded picture are often a few MB
const MAX_AGENT_FILE = 256 * 1024;

function userAgentDirs() {
  const roots = (process.env.CLAUDE_CONFIG_DIR || '').split(',').map((d) => d.trim()).filter(Boolean);
  roots.push(path.join(os.homedir(), '.claude'));
  return [...new Set(roots)].map((r) => path.join(r, 'agents'));
}

/** agents/ folders of installed plugins: ~/.claude/plugins/{cache,marketplaces}/<…>/agents, up to 4 levels deep. */
function pluginAgentDirs() {
  const out = [];
  const walk = (dir, depth) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!e.isDirectory() || e.name.startsWith('.') || e.name === 'node_modules') continue;
      const p = path.join(dir, e.name);
      if (e.name === 'agents') out.push(p);
      else if (depth > 0) walk(p, depth - 1);
    }
  };
  const roots = (process.env.CLAUDE_CONFIG_DIR || '').split(',').map((d) => d.trim()).filter(Boolean);
  roots.push(path.join(os.homedir(), '.claude'));
  for (const r of new Set(roots)) for (const sub of ['cache', 'marketplaces']) walk(path.join(r, 'plugins', sub), 4);
  return out;
}

/**
 * Reads `name:`, `avatar:` and the optional display names (`displayName:`, `aliases:`) from the
 * leading `---` block of an agent file. Trailing `# comments` are ignored.
 */
function parseFrontmatter(text) {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return {};
  const out = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^(name|avatar|displayName|display_name|nickname|aliases)\s*:\s*(.*)$/.exec(line);
    if (!kv) continue;
    let v = kv[2].trim();
    if (!/^['"]/.test(v)) v = v.replace(/\s+#.*$/, '');
    v = v.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
    const k = kv[1] === 'display_name' || kv[1] === 'nickname' ? 'displayName' : kv[1];
    if (k === 'aliases') out.aliases = v.replace(/^\[|\]$/g, '').split(',').map((x) => x.trim().replace(/^(['"])(.*)\1$/, '$2')).filter(Boolean);
    else out[k] = v;
  }
  return out;
}

/** Where an avatar value points: absolute, ~/…, next to the agent file, or in an avatars/ folder beside it. */
function resolveSvg(value, agentFile, why = {}) {
  if (!value || !/\.svg$/i.test(value)) { why.problem = `"${value}" is not an .svg file`; return null; }
  const dir = path.dirname(agentFile);
  const candidates = value.startsWith('~/') ? [path.join(os.homedir(), value.slice(2))]
    : path.isAbsolute(value) ? [value]
      : [path.join(dir, value), path.join(dir, 'avatars', value), path.join(dir, '..', 'avatars', value)];
  for (const c of candidates) {
    try {
      const real = fs.realpathSync(c);
      if (!/\.svg$/i.test(real)) continue;
      const st = fs.statSync(real);
      if (st.isFile() && st.size > 0 && st.size <= MAX_SVG) return { file: real, mtimeMs: st.mtimeMs };
      why.problem = st.size > MAX_SVG ? `${path.basename(real)} is ${(st.size / 1048576).toFixed(1)} MB (limit ${MAX_SVG / 1048576} MB)` : `${path.basename(real)} is empty`;
      return null;
    } catch {}
  }
  why.problem = `${value} not found (looked in ${candidates.map((c) => c.replace(os.homedir(), '~')).join(', ')})`;
  return null;
}

const keyOf = (name) => String(name || '').toLowerCase().replace(/[\s_\-]+/g, '');

class AvatarIndex {
  constructor() {
    this.files = new Map(); // id → { file, mtimeMs }
    this.view = { global: {}, byProject: {} }; // key → url
    this.signature = '';
  }

  scanDir(dir, into, list) {
    let names;
    try { names = fs.readdirSync(dir); } catch { return; }
    for (const n of names) {
      if (!n.endsWith('.md')) continue;
      const f = path.join(dir, n);
      let text;
      try { if (fs.statSync(f).size > MAX_AGENT_FILE) continue; text = fs.readFileSync(f, 'utf8'); } catch { continue; }
      const fm = parseFrontmatter(text);
      // 1.21: every agent's name (display name first) for the "Assigned to" picker; plugin agents are not listed
      if (list) { const shown = String(fm.displayName || fm.name || n.replace(/\.md$/, '')).trim().slice(0, 80); if (shown && !list.some((x) => keyOf(x) === keyOf(shown))) list.push(shown); }
      if (!fm.avatar) continue;
      const keys = [fm.displayName, ...(fm.aliases || []), fm.name, n.replace(/\.md$/, '')].filter(Boolean);
      const why = {};
      const svg = resolveSvg(fm.avatar, f, why);
      this.report.push({ agent: keys[0], names: keys, file: f.replace(os.homedir(), '~'), avatar: fm.avatar, ok: !!svg, problem: svg ? null : why.problem });
      if (!svg) continue;
      const id = crypto.createHash('sha1').update(svg.file).digest('hex').slice(0, 16);
      this.next.set(id, svg);
      const url = `/api/avatar/${id}.svg?v=${Math.round(svg.mtimeMs)}`;
      for (const k of new Set(keys.map(keyOf))) if (k) into[k] = url;
    }
  }

  /** Rebuilds the index; returns true when what the UI sees changed. */
  refresh(projectPaths) {
    this.next = new Map();
    this.report = [];
    const global = {};
    for (const d of pluginAgentDirs()) this.scanDir(d, global);
    const agents = { global: [], byProject: {} };
    for (const d of userAgentDirs()) this.scanDir(d, global, agents.global); // user agents override plugin agents
    const byProject = {};
    for (const p of projectPaths) {
      const own = {}; const names = [];
      this.scanDir(path.join(p, '.claude', 'agents'), own, names);
      if (Object.keys(own).length) byProject[p] = own;
      if (names.length) agents.byProject[p] = names.sort((x, y) => x.localeCompare(y)).slice(0, 100);
    }
    agents.global = agents.global.sort((x, y) => x.localeCompare(y)).slice(0, 100);
    this.files = this.next;
    this.next = null;
    const view = { global, byProject, report: this.report, agents };
    const sig = JSON.stringify(view);
    if (sig === this.signature) return false;
    this.signature = sig;
    this.view = view;
    return true;
  }

  /** The SVG for an id, or null. */
  read(id) {
    const e = this.files.get(id);
    if (!e) return null;
    try { const buf = fs.readFileSync(e.file); return buf.length <= MAX_SVG ? buf : null; } catch { return null; }
  }
}

module.exports = { AvatarIndex, parseFrontmatter, resolveSvg, keyOf };
