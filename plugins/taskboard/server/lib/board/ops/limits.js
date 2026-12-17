'use strict';
/**
 * Operations: plan limits from the status line bridge and the usage API.
 */

const { str } = require('../core');
const { effectiveLimits } = require('../limits');

const ops = {
  limits(state, a) {
    const clean = (w) => (w && typeof w.used === 'number' ? {
      used: Math.max(0, Math.min(1000, w.used)),
      resetsAt: Number(w.resetsAt) || null,
      usedUsd: w.usedUsd != null ? Number(w.usedUsd) : undefined,
      limitUsd: w.limitUsd != null ? Number(w.limitUsd) : undefined,
      period: w.period ? str(w.period, 40) : undefined,
    } : null);
    const next = { five_hour: clean(a.five_hour), seven_day: clean(a.seven_day), spend_limit: clean(a.spend_limit) };
    state.limitsBySource = state.limitsBySource || {};
    const prev = state.limitsBySource.statusline || null;
    const at = Number(a.at) || Date.now();
    if (prev && prev.updatedAt > at) return { __noChange: true, ignored: 'older' };
    const same = prev && JSON.stringify([prev.five_hour, prev.seven_day, prev.spend_limit]) === JSON.stringify([next.five_hour, next.seven_day, next.spend_limit]);
    // keep windows the latest report doesn't carry (Claude Code drops a window after it resets)
    for (const k of Object.keys(next)) if (!next[k] && prev && prev[k] && prev[k].resetsAt && prev[k].resetsAt > Date.now()) next[k] = prev[k];
    const entry = { ...next, updatedAt: at };
    state.limitsBySource.statusline = entry;
    state.bridge = { ...(state.bridge || {}), lastSeen: at, hasRateLimits: true };
    if (same && prev && at - (prev.notifiedAt || 0) < 30000) { entry.notifiedAt = prev.notifiedAt; return { __noChange: true }; }
    entry.notifiedAt = at;
    return { ok: true };
  },

  limitsGet(state) { return effectiveLimits(state); },

  /** Result of a usage-API poll (sent by the leader's poller). */
  limitsApiResult(state, a) {
    state.limitsBySource = state.limitsBySource || {};
    state.limitsStatus = state.limitsStatus || {};
    const at = Number(a.at) || Date.now();
    if (!a.ok) {
      const prevErr = state.limitsStatus.api && state.limitsStatus.api.error;
      state.limitsStatus.api = { ok: false, error: str(a.error, 300), at };
      return prevErr === state.limitsStatus.api.error ? { __noChange: true } : { ok: true };
    }
    state.limitsBySource.api = { five_hour: a.five_hour || null, seven_day: a.seven_day || null, spend_limit: null, updatedAt: at };
    state.limitsStatus.api = { ok: true, at };
    return { ok: true };
  },

  setLimitsSource(state, a) {
    const source = ['statusline', 'api', 'both'].includes(a.source) ? a.source : 'statusline';
    state.limitsConfig = { ...(state.limitsConfig || {}), source };
    if (source === 'statusline' && state.limitsStatus) delete state.limitsStatus.api;
    return { source };
  },

  bridgePing(state, a) {
    const prev = state.bridge || {};
    const at = Number(a.at) || Date.now();
    state.bridge = { lastSeen: at, hasRateLimits: !!a.hasRateLimits, version: a.version ? str(a.version, 40) : prev.version || null };
    if (prev.hasRateLimits === state.bridge.hasRateLimits && at - (prev.lastSeen || 0) < 30000) return { __noChange: true };
    return { ok: true };
  },
};

module.exports = ops;
