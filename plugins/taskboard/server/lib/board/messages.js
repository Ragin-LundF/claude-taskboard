'use strict';
/**
 * Messages to agents (user messages, pause notices, budget warnings, chat) and who receives them.
 */

const { str, now } = require('./core');

/** Process ids an agent worked under in a project (to deliver messages to its session). */
function agentPids(state, project, name) {
  const n = String(name || '').toLowerCase(); const pids = new Set();
  for (const t of Object.values(state.tasks)) {
    if (t.project !== project) continue;
    for (const w of t.work || []) if (w.pid && String(w.name || t.assignee || '').toLowerCase() === n) pids.add(w.pid);
  }
  return pids;
}

/** Is a message / pause for this agent meant for the calling session (process ids of the caller)? */
function reachesCaller(state, m, a) {
  const pids = new Set((a.pids || []).map(Number).filter(Boolean));
  // 1.23: chat messages go to one session (by session id, else its Claude process)
  if (m.session) return !!((a.session && String(a.session) === m.session) || (m.pid && pids.has(Number(m.pid))));
  const live = a.livePids ? new Set(a.livePids.map(Number)) : null;
  const sameProject = a.project && m.project === a.project;
  if (a.agentType && m.to && String(a.agentType).toLowerCase() !== String(m.to).toLowerCase()) return false;
  const target = [...agentPids(state, m.project, m.to)];
  if (!target.length || !pids.size) return sameProject;
  if (target.some((p) => pids.has(p))) return true;
  // the agent's processes are all gone (restart): any session of the project takes it
  return sameProject && live != null && !target.some((p) => live.has(p));
}

function pushMessage(state, m) {
  state.messages = Array.isArray(state.messages) ? state.messages : [];
  state.nextMid = state.nextMid || 1;
  const msg = { id: `M-${state.nextMid++}`, kind: m.kind || 'message', project: m.project, to: str(m.to, 80) || null, taskId: m.taskId || null, ...(m.qid ? { qid: m.qid } : {}), text: str(m.text, m.kind === 'chat' ? 4000 : 500).trim(), ...(m.session ? { session: str(m.session, 80), pid: Number(m.pid) || null } : {}), at: now(), delivered: false, deliveredAt: null };
  state.messages.push(msg);
  // keep all undelivered, and the latest 100 delivered
  const done = state.messages.filter((x) => x.delivered);
  if (done.length > 100) { const drop = new Set(done.slice(0, done.length - 100).map((x) => x.id)); state.messages = state.messages.filter((x) => !drop.has(x.id)); }
  return msg;
}

/** A "parked for later" notice the agent has not received yet is no longer needed. */
function dropLaterNotice(state, qid) {
  if (!Array.isArray(state.messages)) return;
  state.messages = state.messages.filter((m) => !(m.kind === 'later' && m.qid === qid && !m.delivered));
}

function messageText(m) {
  if (m.kind === 'pause') return m.text;
  if (m.kind === 'budget' || m.kind === 'later' || m.kind === 'conflict') return m.text;
  if (m.kind === 'chat') return `The user wrote to you in the taskboard chat: ${m.text}`;
  return `Message from the user${m.to ? ` to ${m.to}` : ''}${m.taskId ? ` (${m.taskId})` : ''}: ${m.text}`;
}

module.exports = { agentPids, reachesCaller, pushMessage, dropLaterNotice, messageText };
