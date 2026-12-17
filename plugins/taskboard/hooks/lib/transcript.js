'use strict';
/**
 * Reading a session transcript (JSONL) from the end: the questions the agent's last message asks.
 */
const fs = require('fs');

function readTail(file, bytes = 600000) {
  const st = fs.statSync(file);
  const start = Math.max(0, st.size - bytes);
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(st.size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    const text = buf.toString('utf8');
    return (start ? text.slice(text.indexOf('\n') + 1) : text).split('\n');
  } finally { fs.closeSync(fd); }
}

function isRealUserMessage(j) {
  if (j.type !== 'user' || j.isMeta || !j.message) return false;
  const c = j.message.content;
  if (typeof c === 'string') return true;
  return Array.isArray(c) && c.some((b) => b && b.type === 'text') && !c.some((b) => b && b.type === 'tool_result');
}

/** Questions in the final assistant text of this turn, unless the turn already used the board's question tools. */
function unpushedQuestions(transcriptPath) {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) return [];
  const entries = [];
  for (const line of readTail(transcriptPath)) {
    if (!line.trim()) continue;
    try { entries.push(JSON.parse(line)); } catch { /* partial line */ }
  }
  let start = 0;
  for (let i = entries.length - 1; i >= 0; i--) if (isRealUserMessage(entries[i])) { start = i + 1; break; }
  let lastText = '';
  for (const e of entries.slice(start)) {
    if (e.type !== 'assistant' || !e.message || !Array.isArray(e.message.content)) continue;
    for (const b of e.message.content) {
      if (b.type === 'tool_use' && /board_ask/.test(b.name || '')) return [];
      if (b.type === 'tool_use') lastText = ''; // only text written after the last tool call counts
      if (b.type === 'text' && b.text) lastText += `\n${b.text}`;
    }
  }
  const noCode = lastText.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, (m) => m.replace(/\?/g, ''));
  return noCode.split('\n')
    .map((l) => l.trim().replace(/^([-*>]|\d+[.)])\s+/, '').replace(/\*\*/g, ''))
    .filter((l) => l.length >= 12 && /\?\s*$/.test(l))
    .slice(0, 10);
}

module.exports = { readTail, isRealUserMessage, unpushedQuestions };
