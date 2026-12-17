'use strict';
/**
 * Operations: messages to agents, pause and resume.
 */

const { str, resolveId, now } = require('../core');
const { pushMessage, reachesCaller } = require('../messages');

const ops = {
  /** The user sends a short message to an agent; it arrives with the agent's next step. */
  sendMessage(state, a) {
    if (!state.projects[a.project]) throw new Error('Project not found on the board');
    const chat = a.kind === 'chat' && a.session;
    const text = str(a.text, chat ? 4000 : 500).trim();
    if (!text) throw new Error('message text is required');
    const taskId = a.taskId ? resolveId(state, a.taskId) : null;
    return pushMessage(state, { kind: chat ? 'chat' : 'message', project: a.project, to: a.to, taskId, text, ...(chat ? { session: a.session, pid: a.pid } : {}) });
  },

  /** Pause an agent: it finishes its current step and waits in board_wait until resumed. */
  pause(state, a) {
    if (!state.projects[a.project] || !a.agent) throw new Error('project and agent are required');
    state.pauses = state.pauses || {};
    const key = `${a.project}|${String(a.agent).toLowerCase()}`;
    if (state.pauses[key]) return { __noChange: true, paused: true };
    state.pauses[key] = { project: a.project, agent: str(a.agent, 80), at: now() };
    pushMessage(state, { kind: 'pause', project: a.project, to: a.agent, text: `The user paused you (${a.agent}) on the taskboard. Finish the current step, then call board_wait and do nothing else until it returns.` });
    return { paused: true };
  },

  resume(state, a) {
    state.pauses = state.pauses || {};
    const key = `${a.project}|${String(a.agent || '').toLowerCase()}`;
    if (!state.pauses[key]) return { __noChange: true, paused: false };
    delete state.pauses[key];
    // a pause notice that never arrived is no longer needed
    state.messages = (state.messages || []).filter((m) => !(m.kind === 'pause' && !m.delivered && m.project === a.project && String(m.to || '').toLowerCase() === String(a.agent || '').toLowerCase()));
    return { paused: false };
  },

  /** Read-only: is the calling session paused (for board_wait)? */
  pauseState(state, a) {
    for (const p of Object.values(state.pauses || {})) {
      if (reachesCaller(state, { project: p.project, to: p.agent }, { ...a, agentType: null })) return { paused: true, agent: p.agent };
    }
    return { paused: false };
  },

  /** Budget warning or other notice from the board server itself. */
  notice(state, a) {
    return pushMessage(state, { kind: a.kind || 'budget', project: a.project, to: a.to, taskId: a.taskId || null, text: a.text });
  },
};

module.exports = ops;
