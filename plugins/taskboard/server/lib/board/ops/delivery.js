'use strict';
/**
 * Operations: handing answers, messages and notes to agents, and board_wait bookkeeping.
 */

const { workerName } = require('../assign');
const { str, now, resolveQid } = require('../core');
const { reachesCaller, messageText } = require('../messages');
const { notesFor, noteText } = require('../notes');
const { deliver, qBrief } = require('../questions');

const ops = {
  /** Answered, undelivered questions for a session (same matching as takeAnswers, read-only). */
  pendingFor(state, a) {
    const pids = new Set((a.pids || []).map(Number).filter(Boolean));
    const dead = new Set((a.deadPids || []).map(Number));
    let answered = 0;
    let open = 0;
    for (const q of Object.values(state.questions)) {
      if (q.hidden) continue;
      const sameProject = a.project && q.project === a.project;
      const mine = q.askerPid && pids.size ? (pids.has(q.askerPid) || (dead.has(q.askerPid) && sameProject)) : sameProject;
      if (!mine) continue;
      if (q.status === 'answered' && !q.delivered) answered++;
      else if (q.status === 'open' && !q.later) open++; // parked questions are not waited for
    }
    const messages = (state.messages || []).filter((m) => !m.delivered && reachesCaller(state, m, a)).length + (a.withNotes ? notesFor(state, a).length : 0);
    return { answered, open, messages };
  },

  waitStart(state, a) {
    state.waiters = state.waiters || {};
    state.waiters[a.id] = { id: a.id, pid: Number(a.pid) || null, askerPid: Number(a.askerPid) || null, project: a.project, askedBy: str(a.askedBy, 80) || null, since: now(), until: a.until || null };
    return { ok: true };
  },

  waitEnd(state, a) {
    if (!state.waiters || !state.waiters[a.id]) return { __noChange: true };
    delete state.waiters[a.id];
    return { ok: true };
  },

  /** A client ended a board_wait early. Two early cuts in a row disable waiting for that client. */
  waitCut(state, a) {
    state.waitSupport = state.waitSupport || {};
    const w = state.waitSupport[a.client] || { cuts: 0 };
    w.cuts = (w.cuts || 0) + 1;
    w.lastCutAfterSec = Math.round(Number(a.afterMs || 0) / 1000);
    w.lastCutAt = now();
    if (w.cuts >= 2) w.disabled = true;
    state.waitSupport[a.client] = w;
    return { ...w };
  },

  /** A board_wait ran normally (answer or full timeout): the client supports waiting. */
  waitOk(state, a) {
    state.waitSupport = state.waitSupport || {};
    const w = state.waitSupport[a.client] || {};
    const longest = Math.max(w.longestSec || 0, Math.round(Number(a.afterMs || 0) / 1000));
    state.waitSupport[a.client] = { cuts: 0, disabled: false, longestSec: longest, lastOkAt: now() };
    return { ok: true };
  },

  waitReset(state, a) {
    state.waitSupport = state.waitSupport || {};
    if (a.client) delete state.waitSupport[a.client]; else state.waitSupport = {};
    return { ok: true };
  },

  waitSupportGet(state, a) {
    return (state.waitSupport || {})[a.client] || null;
  },

  markDelivered(state, a) {
    const q = state.questions[resolveQid(state, a.id)];
    deliver(state, q);
    // board_ask already told the agent the question is parked: the notice is not sent again
    for (const m of state.messages || []) if (m.kind === 'later' && m.qid === q.id && !m.delivered) { m.delivered = true; m.deliveredAt = now(); }
    return qBrief(q);
  },

  /** Hand answered-but-undelivered questions to the asking session (matched by Claude process id, else project). */
  takeAnswers(state, a) {
    const pids = new Set((a.pids || []).map(Number).filter(Boolean));
    const dead = new Set((a.deadPids || []).map(Number));
    const out = [];
    for (const q of Object.values(state.questions)) {
      if (q.status !== 'answered' || q.delivered) continue;
      const sameProject = a.project && q.project === a.project;
      // the asking session matches by process id; if that process is gone (restart, --continue), any session of the project takes it
      const mine = q.askerPid && pids.size ? (pids.has(q.askerPid) || (dead.has(q.askerPid) && sameProject)) : sameProject;
      if (!mine) continue;
      deliver(state, q);
      out.push(qBrief(q));
    }
    const msgs = [];
    for (const m of state.messages || []) {
      if (m.delivered || !reachesCaller(state, m, a)) continue;
      m.delivered = true; m.deliveredAt = now();
      msgs.push({ id: m.id, kind: m.kind, text: messageText(m) });
    }
    // notes only at natural points (end of a turn, the user's next prompt, board_wait), never mid-step
    if (a.withNotes) {
      for (const n of notesFor(state, a)) {
        const busy = Object.values(state.tasks).find((t) => t.project === n.project && t.status === 'in_progress' && (t.work || []).some((w) => w.pid && pids.has(w.pid)));
        Object.assign(n, { status: 'received', receivedAt: now(), receivedBy: str(a.agentType || (busy && workerName(busy)), 80) || null });
        msgs.push({ id: n.id, kind: 'note', text: noteText(n) });
      }
    }
    return { answers: out, messages: msgs };
  },
};

module.exports = ops;
