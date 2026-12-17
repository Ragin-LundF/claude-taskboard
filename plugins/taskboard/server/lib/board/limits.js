'use strict';
/**
 * Plan limits the board shows, by the selected source.
 */

/** The plan limits the board shows, according to the selected source. */
function effectiveLimits(state) {
  const by = state.limitsBySource || {};
  if (!by.statusline && state.limits) by.statusline = state.limits; // data from v1.2
  const source = (state.limitsConfig && state.limitsConfig.source) || 'statusline';
  let pick = null;
  if (source === 'statusline') pick = by.statusline ? ['statusline', by.statusline] : null;
  else if (source === 'api') pick = by.api ? ['api', by.api] : null;
  else {
    const c = [['statusline', by.statusline], ['api', by.api]].filter((x) => x[1]).sort((x, y) => y[1].updatedAt - x[1].updatedAt);
    pick = c[0] || null;
  }
  return pick ? { ...pick[1], source: pick[0] } : null;
}

module.exports = { effectiveLimits };
