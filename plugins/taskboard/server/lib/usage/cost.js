'use strict';
/**
 * Cost of one message by model and token kinds.
 */

module.exports = {
  priceFor(model) {
    const m = String(model || '').toLowerCase();
    return this.prices.find((p) => m.includes(p.match)) || null;
  },

  cost(model, u) {
    let p = this.priceFor(model);
    if (!p) { this.unknownModels.add(model); return null; }
    const prompt = u.in + u.cw5 + u.cw1 + u.cr;
    if (p.longContext && prompt > p.longContext.above) p = { ...p, ...p.longContext };
    return (u.in * p.in + u.out * p.out + u.cr * p.cr + u.cw5 * p.cw + u.cw1 * p.in * 2) / 1e6;
  },
};
