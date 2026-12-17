'use strict';
/**
 * The summary the board and board_usage show: today, 7 and 30 days, the 5-hour block, models.
 */

const { localDay, zero, add, BLOCK_MS, ACTIVE_MS } = require('./totals');

module.exports = {
  summary(now = Date.now()) {
    const todayKey = localDay(now);
    const startOfToday = new Date(now); startOfToday.setHours(0, 0, 0, 0);
    const day7 = startOfToday.getTime() - 6 * 86400000;
    const day30 = startOfToday.getTime() - 29 * 86400000;
    const dayKeys = [];
    for (let i = 13; i >= 0; i--) dayKeys.push(localDay(startOfToday.getTime() - i * 86400000 + 12 * 3600000));

    const scopes = {};
    const scope = (k) => {
      if (!scopes[k]) scopes[k] = { today: zero(), last7: zero(), last30: zero(), days: Object.fromEntries(dayKeys.map((d) => [d, zero()])), models: {} };
      return scopes[k];
    };
    const sessions = {};
    for (const e of this.entries) {
      const keys = ['__all'];
      if (e.project) keys.push(e.project);
      const dk = localDay(e.t);
      for (const k of keys) {
        const s = scope(k);
        if (dk === todayKey) add(s.today, e);
        if (e.t >= day7) add(s.last7, e);
        if (e.t >= day30) { add(s.last30, e); add(s.models[e.model] = s.models[e.model] || zero(), e); }
        if (s.days[dk]) add(s.days[dk], e);
      }
      const ss = sessions[e.session] = sessions[e.session] || { id: e.session, project: e.project, projectName: e.projectName, cost: 0, tokens: 0, first: e.t };
      ss.last = e.t; ss.model = e.model; ss.context = e.context; ss.tokens += e.tokens; ss.cost += e.cost || 0;
    }

    // 5-hour blocks (account-wide): a block starts at the full hour of the first message after the previous block ended
    let block = null;
    for (const e of this.entries) {
      if (!block || e.t >= block.end) {
        const start = new Date(e.t); start.setMinutes(0, 0, 0);
        block = { start: start.getTime(), end: start.getTime() + BLOCK_MS, ...zero() };
      }
      add(block, e);
    }
    const currentBlock = block && now < block.end ? {
      ...block,
      burnPerHour: block.cost / Math.max(0.25, (now - block.start) / 3600000),
    } : null;

    for (const s of Object.values(scopes)) {
      s.days = dayKeys.map((d) => ({ day: d, ...s.days[d] }));
      s.models = Object.entries(s.models).map(([model, v]) => ({ model, ...v })).sort((a, b) => b.cost - a.cost);
    }
    const active = Object.values(sessions).filter((s) => now - s.last < ACTIVE_MS).sort((a, b) => b.last - a.last);
    return {
      generatedAt: now,
      scopes,
      block: currentBlock,
      activeSessions: active,
      unknownModels: [...this.unknownModels],
      hasData: this.entries.length > 0,
      scan: { ...this.stats, entries: this.entries.length, newestEntry: this.entries.length ? this.entries[this.entries.length - 1].t : null },
    };
  },
};
