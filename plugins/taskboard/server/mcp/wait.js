'use strict';
/**
 * board_wait: the agent waits (no tokens) for answers, messages or the end of a pause.
 * Remembers apps that cut long tool calls, and turns waiting off for them.
 */

const CUT_WINDOW_MS = 5 * 60000; // apps cut long tool calls after fixed short times; later ends are the user stopping
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** One waiter per MCP server (one session). send writes JSON-RPC messages (progress notifications). */
function createWaiter({ node, project, send }) {
  let clientInfo = null;
  let activeWait = null;
  let lastTimeoutAt = 0;
  let waitSeq = 0;

  async function recordCut(client, started) {
    const after = Date.now() - started;
    if (after >= CUT_WINDOW_MS) return null;
    return node.op('waitCut', { client, afterMs: after });
  }

  /** Identifies the host app, so a host that cuts long tool calls is remembered across sessions. */
  function clientKey() {
    const host = process.env.ORCA_APP_VERSION ? 'orca' : (process.env.CLAUDE_CODE_ENTRYPOINT || 'unknown');
    return `${(clientInfo && clientInfo.name) || 'client'} · ${host}`;
  }

  async function boardWait(a, ctx) {
    const client = clientKey();
    const off = (sup) => `board_wait is turned off for this app (${client}) because it ended the last waits early (after ~${sup.lastCutAfterSec}s). Do not call board_wait again. End your turn now; answers reach you automatically on your next turn.`;
    let sup = await node.op('waitSupportGet', { client });
    if (sup && sup.disabled) return off(sup);
    const pausedNow = (await node.op('pauseState', { pids: [process.ppid], project: project.path })).paused;
    if (!pausedNow && Date.now() - lastTimeoutAt < 120000) return 'You already waited the full time without an answer. Do not wait again: end your turn now; answers reach you automatically on your next turn.';
    if (activeWait) {
      // the previous wait is still running: the app gave up on it without telling us
      activeWait.abandoned = true;
      sup = await recordCut(client, activeWait.started);
      if (sup && sup.disabled) return off(sup);
    }
    const pids = [process.ppid];
    // messages and pause: board_wait also waits while the user paused this agent, and returns for messages
    const takeAll = async () => {
      const r = await node.op('takeAnswers', { pids, project: project.path, withNotes: true });
      const parts = [];
      if (r.answers.length) parts.push(`The user answered on the taskboard:\n${r.answers.map((q) => `- ${q.id}${q.externalId ? ` [${q.externalId}]` : ''} "${q.question}" → ${q.answer}`).join('\n')}`);
      for (const m of r.messages || []) parts.push(m.text);
      return parts.join('\n');
    };
    let paused = (await node.op('pauseState', { pids, project: project.path })).paused;
    let pend = await node.op('pendingFor', { pids, project: project.path, withNotes: true });
    if (!paused && (pend.answered || pend.messages)) return `${await takeAll()}\nContinue the work.`;
    if (!pend.open && !paused) return 'You have no open questions on the board, so there is nothing to wait for. Continue the work or end your turn.';

    const minutes = Math.min(Math.max(Number(a.timeoutMinutes) || 25, process.env.TASKBOARD_TEST ? 0.02 : 1), 55);
    const me = { id: `W-${process.pid}-${++waitSeq}`, started: Date.now(), abandoned: false };
    activeWait = me;
    await node.op('waitStart', { id: me.id, pid: process.pid, askerPid: process.ppid, project: project.path, askedBy: a.askedBy, until: new Date(me.started + minutes * 60000).toISOString() });
    let lastProgress = Date.now();
    try {
      while (Date.now() - me.started < minutes * 60000) {
        await sleep(1500);
        if (me.abandoned) return 'This wait was replaced by a newer one.';
        if (ctx.cancelled) {
          if (Date.now() - me.started < minutes * 60000 * 0.9) await recordCut(client, me.started);
          return 'Waiting was cancelled.';
        }
        pend = await node.op('pendingFor', { pids, project: project.path, withNotes: true });
        const nowPaused = (await node.op('pauseState', { pids, project: project.path })).paused;
        if (paused && !nowPaused) {
          await node.op('waitOk', { client, afterMs: Date.now() - me.started });
          const more = (pend.answered || pend.messages) ? `\n${await takeAll()}` : '';
          return `Continue: the user resumed you.${more}\nContinue the work.`;
        }
        paused = nowPaused;
        if (!paused && (pend.answered || pend.messages)) {
          const text = await takeAll();
          await node.op('waitOk', { client, afterMs: Date.now() - me.started });
          return `${text}\nContinue the work.`;
        }
        if (!pend.open && !paused) return 'No open questions are left (they were answered and already delivered to you, or withdrawn). Continue the work.';
        if (ctx.progressToken != null && Date.now() - lastProgress > 15000) {
          lastProgress = Date.now();
          send({ jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken: ctx.progressToken, progress: Math.round((Date.now() - me.started) / 1000), message: 'waiting for the user on the taskboard' } });
        }
      }
      await node.op('waitOk', { client, afterMs: Date.now() - me.started });
      if (paused) return `Still paused by the user after ${minutes} min. Call board_wait again and do nothing else.`;
      lastTimeoutAt = Date.now();
      return `No answer within ${minutes} min. End your turn now and do not call board_wait again this turn; answers reach you automatically on your next turn.`;
    } finally {
      if (activeWait === me) activeWait = null;
      await node.op('waitEnd', { id: me.id }).catch(() => {});
    }
  }

  return {
    boardWait,
    /** The app's name from initialize (part of the key that remembers apps cutting long calls). */
    setClient(info) { clientInfo = info; },
    /** The session ended in the middle of a wait: the app gave up on the tool call. */
    async endActive() {
      if (activeWait) await Promise.race([recordCut(clientKey(), activeWait.started).catch(() => {}), sleep(800)]);
    },
  };
}

module.exports = { createWaiter, sleep };
