/**
 * The usage panel: tokens, cost, plan limits.
 */
import { state, esc, S, usage, $ } from './core.js';
import { money, when, fmtTok, ago, shortModel, hm, namesOf, ME, avatarUrl, colorFor, workerOf } from './helpers.js';
import { limitInfo, resetText, until } from './limits.js';
import { closePops } from './board.js';
import { render } from './modal.js';

export function limitTile(key, title, blockCost) {
  const x = limitInfo(key);
  if (!x) return `<div class="lt"><div class="k">${title}</div><div class="v" style="color:var(--fnt)">–</div><div class="s">No data yet. Pick a source above.</div></div>`;
  const src = `${state.limits.source === 'api' ? 'usage API' : 'status line'} · as of ${resetText({ resetsAt: state.limits.updatedAt })}`;
  if (x.stale && x.reset) return `<div class="lt"><div class="k">${title}<em>no current data</em></div><div class="v" style="color:var(--fnt)">–</div><div class="s">The window has reset since the last update (${esc(resetText({ resetsAt: state.limits.updatedAt }))}). Waiting for fresh numbers.</div></div>`;
  let pace = '';
  if (!x.stale) {
    if (x.hitAt) pace = `<div class="pace bad">Limit reached around ${esc(resetText({ resetsAt: x.hitAt }))} at this pace</div>`;
    else if (x.elapsed != null && x.used > x.elapsed + 10) pace = `<div class="pace mid">Ahead of pace (${Math.round(x.elapsed)}% of the time used)</div>`;
    else if (x.elapsed != null) pace = `<div class="pace">On track (${Math.round(x.elapsed)}% of the time used)</div>`;
  }
  return `<div class="lt ${x.level}"><div class="k">${title}<em>${x.stale ? 'stale · ' : ''}${esc(src)}</em></div>
      <div class="v">${Math.round(x.left)}% left</div>
      <div class="gauge" title="White marker: how much of the window's time has passed"><i style="width:${Math.min(100, x.used)}%"></i>${x.elapsed != null ? `<b style="left:calc(${x.elapsed}% - 1px)"></b>` : ''}</div>
      <div class="s">${Math.round(x.used)}% used · ${x.reset ? 'window reset, waiting for an update' : x.resetsAt ? `resets ${esc(resetText(x))}, in ${esc(until(x.resetsAt))}` : ''}</div>
      ${pace}${blockCost != null ? `<div class="s">${money(blockCost)} API-equivalent this block</div>` : ''}</div>`;
}

/** Usage and archive have their own scope switch: the project picked in the header, or all projects. */
export function scopeSeg(key) {
  if (S.project === '__all') return `<span class="chip">all projects</span>`;
  const all = !!S[key]; const name = (state.projects[S.project] || {}).name || 'project';
  return `<span class="seg"><button class="${all ? '' : 'on'}" data-scope="${key}" data-v="0">${esc(name)}</button><button class="${all ? 'on' : ''}" data-scope="${key}" data-v="1">All projects</button></span>`;
}

export const scopeKey = (key) => (S.project === '__all' || S[key] ? '__all' : S.project);

export function sourceHtml(u) {
  const sv = state.server || {}; const sc = u.scan;
  const L = sc ? sc.lines : null;
  const reasons = L ? [['noUsage', 'without token usage (normal: your messages, tool results)'], ['notAssistant', 'not from the assistant'], ['noModel', 'without a model'], ['synthetic', 'synthetic (not billed)'], ['badJson', 'unreadable'], ['badTime', 'without a valid time'], ['old', 'older than 35 days'], ['duplicate', 'duplicates (streamed twice)']].filter(([k]) => L[k]) : [];
  return `<details class="srcinfo"><summary>Where these numbers come from</summary>
      <div class="unote">Board server PID ${esc(sv.pid || '?')} · user ${esc(sv.user || '?')} · data folder <code>${esc(sv.home || '?')}</code></div>
      ${sc ? `<table class="tbl"><tr><th>Session log folder</th><th class="num">Files</th><th class="num">Last 35 days</th><th class="num">Newest</th></tr>${sc.roots.map((r) => `<tr><td><code>${esc(r.path)}</code>${r.exists ? '' : ' <span class="muted">(missing)</span>'}</td><td class="num">${r.files}</td><td class="num">${r.recent}</td><td class="num">${r.newest ? esc(when(new Date(r.newest).toISOString())) : '–'}</td></tr>`).join('')}</table>
        <div class="unote">${L.read.toLocaleString()} lines read, <b>${L.counted.toLocaleString()} counted</b>${reasons.length ? '; skipped: ' + reasons.map(([k, t]) => `${L[k].toLocaleString()} ${t}`).join(', ') : ''}. Newest counted message: ${sc.newestEntry ? esc(when(new Date(sc.newestEntry).toISOString())) : 'none'}. Scan took ${sc.scanMs} ms.</div>
        ${Object.entries(sc.samples || {}).filter(([k]) => !['noUsage', 'old', 'duplicate', 'synthetic'].includes(k)).map(([k, v]) => `<div class="unote">Example of a skipped line (${esc(k)}): <code>${esc(v)}</code></div>`).join('')}
        <div class="unote">More folders can be added with the environment variable <code>TASKBOARD_TRANSCRIPTS</code> (separated by <code>:</code>).</div>` : '<div class="unote">This board server is older than 1.16.1 and sends no scan details yet.</div>'}
    </details>`;
}

export function usageHtml() {
  const u = usage && !usage.pending ? usage : { pending: true, hasData: false, scopes: {}, activeSessions: [], unknownModels: [] };
  const sk = scopeKey('usageAll'); const sc = u.scopes[sk];
  const scopeName = S.project === '__all' ? 'all projects' : ((state.projects[S.project] || {}).name || 'project');
  const empty = { cost: 0, tokens: 0, out: 0, messages: 0 };
  const tile = (k, x) => (u.pending ? `<div class="tile"><span class="k">${k}</span><span class="v" style="color:var(--fnt)">…</span><span class="s">reading session logs</span></div>`
    : `<div class="tile"><span class="k">${k}</span><span class="v">${money(x.cost)}</span><span class="s">${fmtTok(x.tokens)} tokens</span></div>`);
  const days = sc ? sc.days : [];
  const max = Math.max(...days.map((d) => d.cost), 0.01);
  const todayKey = days.length ? days[days.length - 1].day : '';
  let sessions = u.activeSessions || [];
  if (sk !== '__all') sessions = sessions.filter((x) => x.project === S.project);
  const now = Date.now();
  const ls = state.limitsSources || { source: 'statusline' };
  const srcAgo = (t) => (t ? ago(new Date(t).toISOString()) : 'no data yet');
  const apiSt = ls.apiStatus;
  usageHtml._days = days;
  const sc0 = u.scan; const newest = sc0 ? Math.max(0, ...sc0.roots.map((r) => r.newest || 0)) : 0;
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  const allToday = (u.scopes.__all || {}).today;
  const warn = !u.pending && sc0 && newest >= t0.getTime() && allToday && !allToday.tokens
    ? `<div class="box note" style="--pc:var(--doing)"><b>Session logs changed today, but no message from today was counted.</b><div class="muted" style="margin-top:4px">Open “Where these numbers come from” below: it shows which lines were skipped and why. Please send that line to the plugin's issue tracker.</div></div>` : '';
  void scopeName;
  return `<div class="sh"><h2>Usage</h2>${scopeSeg('usageAll')}<span class="sp"></span><button class="x" data-close aria-label="Close">✕</button></div>
    <div class="sb">${warn}${u.pending ? '<div class="box note" style="display:flex;gap:10px;align-items:center"><span class="spin"></span><div><b>Reading the session logs…</b><div class="muted">After a restart or an update the board reads up to 35 days of logs once. Large histories take a little while; the numbers appear by themselves.</div></div></div>' : ''}
      <div class="srcbar"><span>Plan limits from</span><span class="seg">
        <button data-src="statusline" class="${ls.source === 'statusline' ? 'on' : ''}" title="Only terminal sessions deliver data. No Keychain access.">Status line</button>
        <button data-src="api" class="${ls.source === 'api' ? 'on' : ''}" title="Works for chat windows, the desktop app and the terminal. Reads your Claude Code login (macOS asks once). Unofficial endpoint.">Usage API</button>
        <button data-src="both" class="${ls.source === 'both' ? 'on' : ''}" title="Use whichever source has the newest numbers.">Both</button></span>
        <span class="srcst ${ls.statusline && now - ls.statusline < 30 * 60000 ? 'ok' : ''}" title="Terminal sessions deliver limits through the status line bridge (/taskboard-limits)."><i></i>Status line: ${esc(srcAgo(ls.statusline))}</span>
        ${ls.source === 'statusline' ? '' : `<span class="srcst ${apiSt ? (apiSt.ok ? 'ok' : 'err') : ''}" title="${esc(apiSt && !apiSt.ok ? apiSt.error : 'Polled every few minutes with your Claude Code login.')}"><i></i>Usage API: ${esc(apiSt && !apiSt.ok ? 'error: ' + apiSt.error : srcAgo(ls.api))}</span>`}</div>
      <div class="lim">${limitTile('five_hour', '5-hour window', u.block ? u.block.cost : null)}${limitTile('seven_day', 'Week')}</div>
      <div class="tiles">${tile('Today', sc ? sc.today : empty)}${tile('7 days', sc ? sc.last7 : empty)}${tile('30 days', sc ? sc.last30 : empty)}</div>
      ${state.projects[S.project] ? (() => { const pv = state.projects[S.project]; const ptok = (u.scopes[S.project] || {}).today; const used = ptok ? ptok.tokens : 0; const pct = pv.budgetDaily ? Math.round(used / pv.budgetDaily * 100) : null; return `<div class="pbud"><label for="pBudget">Daily token budget for ${esc(pv.name)}</label><input id="pBudget" type="number" min="0" step="100" value="${pv.budgetDaily ? Math.round(pv.budgetDaily / 1000) : ''}" placeholder="none"><span class="muted">thousand tokens</span><button class="btn sm" data-pbudget="${esc(S.project)}">Save</button>${pct != null ? `<span class="xchip ${pct >= 100 ? 'red' : pct >= 80 ? 'amber' : ''}" title="${fmtTok(used)} of ${fmtTok(pv.budgetDaily)} tokens today">${pct} % today</span>` : ''}<span class="muted" style="flex-basis:100%">When it is reached, the agents get one line asking them to finish the step and check with you.</span></div>`; })() : ''}
      <div class="sub">Cost per day · last ${days.length || 14} days</div>
      <div class="days" id="days"><span class="ymax">${money(max)}</span>${days.map((d, i) => `<div class="${d.day === todayKey ? 'today' : ''}" data-i="${i}"><i style="height:${d.cost > 0 ? Math.max(2, (d.cost / max) * 100) : 0}%"></i></div>`).join('')}</div>
      <div class="xl">${days.map((d, i) => `<span>${i % 2 === (days.length - 1) % 2 ? esc(new Date(d.day + 'T12:00').toLocaleDateString([], { day: 'numeric', month: 'numeric' })) : ''}</span>`).join('')}</div>
      <div class="sub">Active sessions</div>
      <div style="overflow-x:auto"><table class="tbl"><tr><th>Project</th><th>Model</th><th class="num">Context</th><th class="num">Cost</th><th class="num">Last</th></tr>${sessions.length ? sessions.slice(0, 8).map((x) => `<tr><td><span class="ldot"></span>${esc(x.projectName || '?')}</td><td>${esc(shortModel(x.model))}</td><td class="num">${fmtTok(x.context)}</td><td class="num">${money(x.cost)}</td><td class="num">${now - x.last < 60000 ? 'just now' : esc(hm(now - x.last)) + ' ago'}</td></tr>`).join('') : '<tr><td colspan="5" class="muted">No session active in the last 15 minutes</td></tr>'}</table></div>
      <div class="sub">Models · 30 days</div>
      <table class="tbl"><tr><th>Model</th><th class="num">Tokens</th><th class="num">Cost</th></tr>${sc && sc.models.length ? sc.models.slice(0, 6).map((m) => `<tr><td>${esc(shortModel(m.model))}</td><td class="num">${fmtTok(m.tokens)}</td><td class="num">${money(m.cost)}</td></tr>`).join('') : '<tr><td colspan="3" class="muted">No usage yet</td></tr>'}</table>
      ${sourceHtml(u)}
      <div class="unote">${u.pending ? 'Reading the session logs… ' : ''}Cost is an API list-price estimate from the local session logs${u.unknownModels && u.unknownModels.length ? ' (no price for ' + esc(u.unknownModels.map(shortModel).join(', ')) + ')' : ''}. On a subscription it shows what the same usage would cost on the API.</div>
    </div>`;
}

/** Which agent files declare an avatar, which names they match, and why one is missing. */
export function avatarsHtml() {
  const rep = (state.avatars || {}).report || [];
  const names = [...new Set(state.tasks.filter((t) => !t.archived).flatMap((t) => namesOf(t)).filter((n) => n !== ME))].sort();
  const missing = names.filter((n) => !avatarUrl(n, (state.tasks.find((t) => namesOf(t).includes(n)) || {}).project));
  return `<div class="sh"><h2>Agent avatars</h2><span class="sp"></span><button class="x" data-close aria-label="Close">✕</button></div>
    <div class="sb">
      ${missing.length ? `<div class="box note" style="--pc:var(--doing)"><b>No avatar for:</b> ${missing.map(esc).join(', ')}<div class="muted" style="margin-top:6px">A card's assignee must match an agent's file name, its <code>name:</code>, or a <code>displayName:</code> / <code>aliases:</code> entry in the agent file (case, spaces, - and _ don't matter).</div></div>` : '<div class="muted">Every assignee on the board has an avatar.</div>'}
      <div class="sub">Agent files with an avatar entry</div>
      ${rep.length ? rep.map((r) => `<div class="dec"><small>${esc(r.file)}</small><b>${r.ok ? '✓' : '✕'} ${esc(r.agent)} <span class="muted">· avatar: ${esc(r.avatar)}</span></b>
        <span class="muted">Matches: ${r.names.map(esc).join(', ')}</span>${r.problem ? `<span style="color:#ffb3b3">${esc(r.problem)}</span>` : ''}</div>`).join('') : '<div class="empty">No agent file with an <code>avatar:</code> entry was found in ~/.claude/agents, the projects\' .claude/agents or installed plugins.</div>'}
      <div class="unote">The board rescans every 15 seconds.</div>
    </div>`;
}

export function archiveHtml() {
  const sk = scopeKey('archAll');
  const list = state.tasks.filter((t) => t.archived && (sk === '__all' || t.project === sk)).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  const total = state.tasks.filter((t) => t.archived).length; const sv = state.server || {};
  return `<div class="sh"><h2>Archive</h2>${list.length ? `<span class="cnt">${list.length}</span>` : ''}${scopeSeg('archAll')}<span class="sp"></span><button class="x" data-close aria-label="Close">✕</button></div>
    <div class="sb">${list.length ? list.map((t) => `<div class="arch"><span class="chip">${esc(t.id)}</span>${sk === '__all' && state.projects[t.project] ? `<span class="chip"><i style="background:${colorFor(t.project)}"></i>${esc(state.projects[t.project].name)}</span>` : ''}<span class="t" title="${esc(t.title)}">${esc(t.title)}</span><button class="btn sm" data-sel="${esc(t.id)}">Details</button><button class="btn sm" data-restore="${esc(t.id)}">Restore</button></div>`).join('') : `<div class="empty">${total ? `No archived cards in this project. ${total} in other projects: switch to <b>All projects</b> above.` : 'Archived cards land here and can be restored.'}</div>`}
      <div class="unote" style="margin-top:auto">${total} archived card${total === 1 ? '' : 's'} in total · read from <code>${esc(sv.boardFile || '?')}</code> by board server PID ${esc(sv.pid || '?')} (user ${esc(sv.user || '?')})</div></div>`;
}

/** Confirmation before a project leaves the board. Shows what goes, and that files stay untouched. */
export function rmProjectHtml() {
  const p = S.rmProj; const v = state.projects[p];
  if (!v) { S.side = null; return ''; }
  const ts = state.tasks.filter((t) => t.project === p);
  const open = ts.filter((t) => !t.archived && t.status !== 'done').length;
  const fin = ts.filter((t) => !t.archived && t.status === 'done').length;
  const arch = ts.filter((t) => t.archived).length;
  const qs = (state.questions || []).filter((q) => q.project === p);
  const openQ = qs.filter((q) => q.status === 'open').length;
  const busy = [...new Set([...ts.filter((t) => !t.archived && t.status === 'in_progress' && workerOf(t) && t.agentAlive !== false).map((t) => workerOf(t)), ...(state.waiters || []).filter((w) => w.project === p).map((w) => w.askedBy || 'An agent')])].map((name) => ({ name }));
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  return `<div class="sh"><h2>Remove project</h2><span class="sp"></span><button class="x" data-close aria-label="Close">✕</button></div>
    <div class="sb rmp">
      <div>Remove <b>${esc(v.name)}</b> from the board?<div style="margin-top:4px"><code>${esc(p)}</code>${v.missing ? ' <span class="miss">this folder no longer exists</span>' : ''}</div></div>
      ${ts.length || qs.length ? `<div>This deletes from the board:<ul>${open ? `<li>${n(open, 'open card', 'open cards')}</li>` : ''}${fin ? `<li>${n(fin, 'finished card', 'finished cards')}</li>` : ''}${arch ? `<li>${n(arch, 'archived card', 'archived cards')}</li>` : ''}${qs.length ? `<li>${n(qs.length, 'question', 'questions')}${openQ ? ` (${openQ} still open)` : ''}</li>` : ''}</ul></div>` : '<div>The project has no cards and no questions.</div>'}
      <div class="muted">Your code and files are not touched. Removed cards and questions can't be restored.</div>
      ${busy.length ? `<div class="box note" style="--pc:var(--doing)">${esc(busy.map((a) => a.name).join(', '))} ${busy.length > 1 ? 'are' : 'is'} active in this project. The project comes back as soon as an agent uses the board there again.</div>` : ''}
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:4px"><button class="btn" data-close>Cancel</button><button class="btn danger" data-rmgo="${esc(p)}">Remove project</button></div>
    </div>`;
}

export function askRemoveProject(p) { if (!state.projects[p]) return; closePops(); S.rmProj = p; S.side = 'rmproject'; render(); setTimeout(() => { const b = $('[data-rmgo]'); if (b) b.focus(); }, 30); }
