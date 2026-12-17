'use strict';
/**
 * board_usage text: plan limits and the token cost estimate.
 */

function money(v) { return `$${(v || 0).toFixed(v >= 100 ? 0 : 2)}`; }
function tok(v) { return v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${Math.round(v / 1e3)}k` : String(v || 0); }

function formatUsage(u, project) {
  const line = (label, x) => `${label}: ${money(x.cost)} · ${tok(x.tokens)} tokens (${tok(x.out)} output)`;
  const out = [];
  const lim = u.limits;
  const winTxt = (label, w) => {
    if (!w) return null;
    const reset = w.resetsAt && w.resetsAt <= Date.now();
    return `${label}: ${reset ? 0 : Math.round(w.used)}% used, ${reset ? 100 : Math.max(0, 100 - Math.round(w.used))}% left${w.resetsAt && !reset ? `, resets ${new Date(w.resetsAt).toLocaleString()}` : ''}`;
  };
  if (lim) {
    out.push(`Plan limits (via ${lim.source === 'api' ? 'usage API' : 'status line'}, ${new Date(lim.updatedAt).toLocaleTimeString()}):`);
    for (const l of [winTxt('5-hour window', lim.five_hour), winTxt('Weekly', lim.seven_day), winTxt('Spend limit', lim.spend_limit)]) if (l) out.push(`  ${l}`);
  } else {
    out.push('Plan limits: not available yet. Choose a source in the board\'s usage panel (status line via /taskboard-limits, or usage API).');
  }
  out.push('Token cost below is an API-equivalent estimate:');
  if (!u || u.pending) { out.push('Usage is still being read from the session logs; try again in a few seconds.'); return out.join('\n'); }
  if (!u.hasData) { out.push('No Claude Code session logs found.'); return out.join('\n'); }
  const all = u.scopes.__all;
  const mine = u.scopes[project.path];
  if (u.block) out.push(`Current 5h block: ${money(u.block.cost)}, ends ${new Date(u.block.end).toLocaleTimeString()}, burn ${money(u.block.burnPerHour)}/h`);
  out.push(line('All projects today', all.today), line('All projects 7 days', all.last7), line('All projects 30 days', all.last30));
  if (mine) out.push(line(`${project.name} today`, mine.today), line(`${project.name} 7 days`, mine.last7));
  return out.join('\n');
}

module.exports = { formatUsage, money, tok };
