'use strict';
/**
 * Token usage, plan limits from the usage API, and token budgets.
 */

const { fetchPlanLimits } = require('../usage/planlimits');
const { log } = require('./log');

const API_POLL_MS = Number(process.env.TASKBOARD_LIMITS_POLL_MS || 150000);

module.exports = {
  /** Poll the usage endpoint only while the selected source includes it. */
  updateApiPolling() {
    const source = (this.state.limitsConfig && this.state.limitsConfig.source) || 'statusline';
    const want = source === 'api' || source === 'both';
    if (want && !this.apiTimer) {
      const tick = () => this.pollApi();
      setImmediate(tick);
      this.apiTimer = setInterval(tick, API_POLL_MS);
      this.apiTimer.unref();
    } else if (!want && this.apiTimer) {
      clearInterval(this.apiTimer);
      this.apiTimer = null;
    }
  },

  async pollApi() {
    if (this.apiPolling || this.role !== 'leader') return;
    this.apiPolling = true;
    try {
      const r = await fetchPlanLimits();
      this.applyLocal('limitsApiResult', { ok: true, ...r, at: Date.now() });
    } catch (e) {
      this.applyLocal('limitsApiResult', { ok: false, error: e.message, at: Date.now() });
    } finally {
      this.apiPolling = false;
    }
  },

  async refreshUsage() {
    await this.usage.scan();
    this.usageSummary = this.usage.summary();
    if (this.refreshDerived()) this.broadcast();
    this.checkBudgets();
    const payload = `event: usage\ndata: ${JSON.stringify(this.usageSummary)}\n\n`;
    for (const res of this.clients) res.write(payload);
  },

  /** Token budgets: cards (tokens spent on the card) and projects (tokens today). Warnings go to the agents once. */
  checkBudgets() {
    if (!this.state || !this.derived) return;
    const cards = Object.values(this.state.tasks).filter((t) => t.budget && !t.budgetWarned && t.status !== 'done')
      .map((t) => ({ id: t.id, tokens: ((this.derived.usage[t.id] || {}).tokens || 0) + ((this.derived.usage[t.id] || {}).subTokens || 0) })).filter((c) => c.tokens > 0);
    const d = new Date(); const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const scopes = (this.usageSummary && this.usageSummary.scopes) || {};
    const projects = Object.entries(this.state.projects).filter(([, v]) => v.budgetDaily && v.budgetWarnedDay !== day)
      .map(([p]) => ({ project: p, tokens: ((scopes[p] || {}).today || {}).tokens || 0 }));
    if (!cards.length && !projects.length) return;
    try { this.applyLocal('budgetCheck', { cards, projects, day }); } catch (e) { log('budget check failed', e.message); }
  },
};
