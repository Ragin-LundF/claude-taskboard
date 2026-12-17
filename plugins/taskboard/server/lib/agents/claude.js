'use strict';
/**
 * Agent adapter for Claude Code (1.23).
 * Everything the chat window and the agent pets need to know about one agent type lives in an
 * adapter: where its session logs are, how to turn a log line into chat items, and how to read
 * its hook input. A Codex adapter would be one more file with the same shape.
 * Local files only; nothing here reaches the model.
 */
const fs = require('fs');
const path = require('path');

const id = 'claude';
const label = 'Claude Code';
const cache = new Map(); // session id → transcript path
const misses = new Map(); // session id → time of the last fruitless search

function roots() {
  // lazy: usage.js pulls in config, which reads env at load time
  return require('../usage').transcriptRoots();
}

/** The session's JSONL log: <root>/<project dir>/<sessionId>.jsonl. Never a path from the browser. */
function transcriptFor(sessionId, hint) {
  const sid = String(sessionId || '').replace(/[^\w-]/g, '');
  if (!sid) return null;
  const ok = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };
  const c = cache.get(sid);
  if (c && ok(c)) return c;
  // a path a hook reported is used only if it is a <sessionId>.jsonl inside a known root
  if (hint && path.basename(hint) === `${sid}.jsonl` && ok(hint)) {
    const real = path.resolve(hint);
    if (roots().some((r) => real.startsWith(path.resolve(r) + path.sep))) { cache.set(sid, real); return real; }
  }
  if (Date.now() - (misses.get(sid) || 0) < 30000) return null;
  for (const r of roots()) {
    let dirs = [];
    try { dirs = fs.readdirSync(r, { withFileTypes: true }); } catch { continue; }
    for (const d of dirs) {
      if (!d.isDirectory()) continue;
      const f = path.join(r, d.name, `${sid}.jsonl`);
      if (ok(f)) { cache.set(sid, f); misses.delete(sid); return f; }
    }
  }
  if (misses.size > 1000) misses.clear();
  misses.set(sid, Date.now());
  return null;
}

const short = (s, n = 140) => { const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
function shortPath(p) {
  const parts = String(p || '').split(/[\\/]/).filter(Boolean);
  return parts.length > 3 ? `…/${parts.slice(-3).join('/')}` : parts.join('/');
}

/** A tool call as one line: what it did, in a few words. */
function toolLine(name, input) {
  const i = input || {};
  const n = String(name || 'tool');
  const mcp = /^mcp__(.+?)__(.+)$/.exec(n);
  if (mcp) return { name: mcp[2], detail: short(i.title || i.question || i.id || i.text || '', 90) };
  switch (n) {
    case 'Bash': return { name: 'Bash', detail: short(i.description || String(i.command || '').split('\n')[0], 110) };
    case 'Read': case 'Write': case 'Edit': case 'MultiEdit': case 'NotebookEdit': return { name: n, detail: shortPath(i.file_path || i.notebook_path) };
    case 'Grep': case 'Glob': return { name: n, detail: short(i.pattern, 90) };
    case 'WebFetch': return { name: n, detail: short(i.url, 100) };
    case 'WebSearch': return { name: n, detail: short(i.query, 100) };
    case 'Task': case 'Agent': return { name: i.subagent_type || 'Agent', detail: short(i.description || i.prompt, 100), agent: true };
    case 'TodoWrite': return { name: 'Todos', detail: `${(i.todos || []).length} items` };
    default: return { name: n, detail: short(Object.values(i).find((v) => typeof v === 'string') || '', 90) };
  }
}

/** Claude Code wraps slash commands and their output in tags: show them as a short line. */
function commandText(s) {
  const name = /<command-name>([^<]*)<\/command-name>/.exec(s);
  if (name) { const args = /<command-args>([^<]*)<\/command-args>/.exec(s); return `${name[1].trim()} ${args ? args[1].trim() : ''}`.trim(); }
  if (/^<local-command-|^<bash-|^<system-reminder>|^Caveat: /.test(s.trim())) return '';
  return null;
}

/**
 * One log line → chat items ({ k: 'user' | 'agent' | 'tool' | 'info', text, name, detail, t }).
 * Thinking, tool results, meta and side-chain (subagent) lines are left out.
 */
function parseLine(j) {
  if (!j || typeof j !== 'object' || j.isSidechain) return [];
  const t = j.timestamp || null;
  if (j.type === 'system' && j.subtype === 'compact_boundary') return [{ k: 'info', text: 'Conversation compacted', t }];
  if (j.type === 'user' && j.message && !j.isMeta) {
    if (j.isCompactSummary) return [];
    const c = j.message.content;
    const texts = typeof c === 'string' ? [c] : Array.isArray(c) && !c.some((b) => b && b.type === 'tool_result') ? c.filter((b) => b && b.type === 'text').map((b) => b.text) : [];
    const out = [];
    for (const s of texts) {
      const cmd = commandText(String(s || ''));
      if (cmd === '') continue;
      if (cmd) out.push({ k: 'info', text: cmd, t });
      else if (String(s).trim()) out.push({ k: 'user', text: String(s).slice(0, 20000), t });
    }
    return out;
  }
  if (j.type === 'assistant' && j.message && Array.isArray(j.message.content)) {
    const out = [];
    for (const b of j.message.content) {
      if (!b) continue;
      if (b.type === 'text' && String(b.text || '').trim()) out.push({ k: 'agent', text: String(b.text).slice(0, 40000), t });
      else if (b.type === 'tool_use') out.push({ k: 'tool', ...toolLine(b.name, b.input), t });
    }
    return out;
  }
  return [];
}

/**
 * What a log line says about the agent's activity, for the pets:
 * 'turn-end' (final reply), 'tool' (called a tool, with its line), 'prompt' (the user wrote), or null.
 */
function activity(j) {
  if (!j || j.isSidechain) return null;
  if (j.type === 'assistant' && j.message) {
    const c = Array.isArray(j.message.content) ? j.message.content : [];
    const tool = [...c].reverse().find((b) => b && b.type === 'tool_use');
    if (tool) return { kind: 'tool', tool: toolLine(tool.name, tool.input) };
    if (j.message.stop_reason === 'end_turn') return { kind: 'turn-end' };
    return { kind: 'reply' };
  }
  if (j.type === 'user' && j.message && !j.isMeta) {
    const c = j.message.content;
    if (Array.isArray(c) && c.some((b) => b && b.type === 'tool_result')) return { kind: 'result' };
    return { kind: 'prompt' };
  }
  return null;
}

/**
 * Hook input → a presence event ({ session, event, kind, message, tool, input }), adapter-neutral.
 * kind: 'working' | 'turn-end' | 'permission' | 'input' | 'idle' | 'ended' | null.
 */
function hookEvent(input) {
  const ev = input.hook_event_name;
  const base = { session: input.session_id, cwd: input.cwd, transcript: input.transcript_path, agentType: input.agent_type || null, event: ev };
  if (ev === 'UserPromptSubmit') return { ...base, kind: 'working' };
  if (ev === 'Stop') return { ...base, kind: 'turn-end', message: short(input.last_assistant_message || '', 160) };
  if (ev === 'SessionEnd') return { ...base, kind: 'ended' };
  if (ev === 'PermissionRequest') return { ...base, kind: 'permission', tool: toolLine(input.tool_name, input.tool_input), toolName: input.tool_name };
  if (ev === 'Notification') {
    const type = String(input.notification_type || '');
    const msg = String(input.message || '');
    if (type === 'permission_prompt' || /permission/i.test(msg)) return { ...base, kind: 'permission', message: short(msg, 160) };
    // idle_prompt: the turn ended a while ago and the prompt waits; not urgent, the pet just dozes
    if (type === 'idle_prompt' || (!type && /waiting for (your )?input/i.test(msg))) return { ...base, kind: 'idle' };
    if (type === 'agent_needs_input' || type === 'elicitation_dialog') return { ...base, kind: 'input', message: short(msg, 160) };
    return null;
  }
  return null;
}

module.exports = { id, label, transcriptFor, parseLine, activity, hookEvent, toolLine };
