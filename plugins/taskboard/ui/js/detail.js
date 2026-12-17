/**
 * The card details view.
 */
import { S, STATUS, state, esc, COLUMNS, DECISION, pending, qDrafts } from './core.js';
import { workerOf, namesOf, ME, colorFor, fmtTok, avatar, when, shownName, userSet, nameK, money, time, hm, conflictsOf } from './helpers.js';
import { attDraftHtml, DROP_NOTE, attBtn, attViewHtml } from './attachments.js';
import { checklist, detailChat, md } from './messages.js';
import { taskById, kidsOf, openQuestions, laterQuestions, sortFor, tokTotal, costTotal } from './views.js';
import { testsOf, budgetPct, scopeChangesOf, sinceReview, openFindings, durShort, colAge, isPaused } from './traces.js';
import { qHtml, waitingFor, tpIds, draftFor, tpRows } from './questions.js';
import { assignPickerHtml } from './assign.js';
import { renderSide } from './modal.js';

export function detailHtml() {
  const t = taskById(S.sel);
  if (!t) { S.side = null; S.sel = null; return ''; }
  const col = STATUS[t.status];
  const kids = kidsOf(t.id);
  const qOpen = [...openQuestions(), ...laterQuestions()].filter((q) => q.taskId === t.id && q.kind !== 'TestPlan');
  const decisions = (state.questions || []).filter((q) => q.taskId === t.id && q.status !== 'open' && q.kind !== 'TestPlan').sort((a, b) => (b.answeredAt || '').localeCompare(a.answeredAt || ''));
  const plans = (state.questions || []).filter((q) => q.taskId === t.id && q.kind === 'TestPlan' && !q.hidden).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const crit = checklist(t.description);
  const proj = (state.projects[t.project] || {}).name || t.project;
  const parent = t.parentId && taskById(t.parentId);
  const tst = testsOf(t);
  const mto = workerOf(t) || namesOf(t).find((n) => n !== ME) || null; // who "Message to" reaches
  const agentState = t.status === 'in_progress' ? (t.agentAlive === false ? ['stopped', 'stop'] : workerOf(t) ? ['working', ''] : ['in progress', '']) : t.status === 'review' ? ['in review', 'rev'] : null;
  if (!['ov', 'tests', 'act'].includes(S.dtab)) S.dtab = 'ov';
  const head = `<div class="dhd"><div class="row"><span class="chip">${esc(t.id)}</span><span class="chip" title="${esc(t.project)}"><i style="background:${colorFor(t.project)}"></i>${esc(proj)}</span>${parent ? `<button class="chip" data-sel="${esc(parent.id)}">↳ part of ${esc(parent.id)} ${esc(parent.title)}</button>` : ''}${t.archived ? '<span class="chip">archived</span>' : ''}${t.source === 'mirror' ? '<span class="chip" title="Mirrored from the agent\'s task list">auto</span>' : ''}${agentState ? `<span class="live ${agentState[1]}">${agentState[0]}</span>` : ''}<span class="sp"></span>
        ${detailChat(t, mto)}${mto && !S.editing ? `<button class="btn sm" data-msgopen title="Send ${esc(mto)} a short message; it arrives with the next step">Message to ${esc(mto)}</button>` : ''}<button class="btn sm" data-editd>${S.editing ? 'Cancel' : 'Edit'}</button><button class="x" data-close aria-label="Close">✕</button></div>
      <h2 class="dtitle">${esc(t.title)}</h2>
      ${S.msgOpen && mto && !S.editing ? `<div class="msgrow"><input id="msgIn" maxlength="500" placeholder="Message to ${esc(mto)}, arrives with the next step" data-msgto="${esc(mto)}" data-msgtask="${esc(t.id)}" data-msgproj="${esc(t.project)}"><button class="btn sm pri" data-msgsend>Send</button></div>` : ''}
      ${S.editing ? '' : `<div class="stp" role="group" aria-label="Move to">${COLUMNS.map((c) => `<button style="--pc:var(${c.c})" class="${t.status === c.status ? 'on' : ''}" data-setst="${c.status}" ${t.status === c.status ? 'aria-pressed="true"' : ''}>${c.label}</button>`).join('')}</div>
      <div class="dtabs" role="tablist">${[['ov', 'Overview'], ['tests', `User tests${tst ? ` <span class="tchip">${tst.passed}/${tst.total}</span>` : ''}`], ['act', 'Activity']].map(([k, l]) => `<button role="tab" class="${S.dtab === k ? 'on' : ''}" data-dtab="${k}">${l}</button>`).join('')}</div>`}</div>`;
  if (S.editing) {
    return head + `<div class="sb det ed">
        <label>Title<input id="dT" value="${esc(t.title)}" maxlength="300"></label>
        <label>Status<select id="dS">${COLUMNS.map((c) => `<option value="${c.status}"${t.status === c.status ? ' selected' : ''}>${c.label}</option>`).join('')}</select></label>
        <div class="two"><label>Spec link<input id="dSp" value="${esc(t.spec || '')}" maxlength="300" placeholder="docs/spec.md#section"></label>
          <label>Waits for<input id="dDep" value="${esc((t.dependsOn || []).join(', '))}" maxlength="200" placeholder="T-3, T-5"></label></div>
        <label>Token budget (thousand tokens)<input id="dB" type="number" min="0" step="10" value="${t.budget ? Math.round(t.budget / 1000) : ''}" placeholder="no budget"></label>
        <div class="sec"><h4>Description<span class="sp"></span><span class="seg"><button class="${S.preview ? '' : 'on'}" data-pv="0">Write</button><button class="${S.preview ? 'on' : ''}" data-pv="1">Preview</button></span></h4>
          ${S.preview ? `<div class="box md">${md(S.draft ?? t.description) || '<span class="muted">Nothing to preview</span>'}</div>` : `<textarea id="dD" maxlength="4000" placeholder="What has to be done. Markdown works: ## headings, - lists, - [ ] checklists, \`code\`, tables">${esc(S.draft ?? t.description ?? '')}</textarea>`}
          <span class="mdhint">Markdown: ## heading · **bold** · *italic* · - list · - [ ] checklist · \`code\` · \`\`\` code block · | table | · [link](https://…)</span></div>
        <div style="display:flex;gap:8px;align-items:center"><button class="btn pri" data-save="${esc(t.id)}">Save</button><button class="btn" data-editd>Cancel</button><span class="sp"></span><button class="btn${S.confirmDelete === t.id ? ' pri' : ''}" data-del="${esc(t.id)}">${S.confirmDelete === t.id ? 'Click again to delete' : 'Delete card'}</button></div>
      </div>`;
  }
  if (S.dtab === 'tests') return head + `<div class="sb det">${plans.length ? userTestsHtml(plans, t) : '<div class="empty" style="margin:auto 0">No user tests yet. When an agent moves the card to Review it adds a test plan, and it shows up here.</div>'}</div>`;
  if (S.dtab === 'act') {
    const tl = [];
    tl.push([t.createdAt, `Created${t.source === 'mirror' ? ' from the agent\'s task list' : t.source === 'ui' ? ' on the board' : ''}${parent ? ' as part of ' + parent.id : ''}`, '']);
    for (const w of t.work || []) { tl.push([w.from, `${w.name || 'An agent'} started working`, 'var(--doing)']); if (w.to) tl.push([w.to, `${w.name || 'The agent'} stopped working${w.tokens ? ` (${fmtTok(w.tokens)} tokens)` : ''}`, 'var(--fnt)']); }
    for (const q of decisions) if (q.answeredAt) tl.push([q.answeredAt, `${q.answeredBy ? q.answeredBy + ' closed' : 'You answered'} ${q.id}`, 'var(--done)']);
    for (const r of t.reworks || []) tl.push([r.at, `Reopened after ${r.from === 'review' ? 'review' : 'being finished'}${r.by ? ' by ' + r.by : ''}${r.reason ? ': ' + r.reason : ''}`, 'var(--rev)']);
    for (const q of qOpen) tl.push([q.createdAt, `${q.askedBy || 'The agent'} asked ${q.id}`, 'var(--rec)']);
    plans.forEach((q, i) => {
      const round = plans.length > 1 ? ` (round ${i + 1})` : '';
      tl.push([q.createdAt, `${q.askedBy || 'The agent'} asked you to test${round}`, 'var(--rec)']);
      if (q.status !== 'open' && q.answeredAt) { const c = q.answerContext || {}; tl.push([q.answeredAt, q.dismissed ? `You skipped the test${round}` : `${q.answeredBy ? q.answeredBy + ' ran the test and sent results' : 'You sent test results'}${round}: ${(c.passed || []).length} of ${c.total || '?'} passed`, (c.open || []).length || q.dismissed ? 'var(--doing)' : 'var(--done)']); }
    });
    if (t.status === 'done' && t.finishedAt) tl.push([t.finishedAt, `Finished${workerOf(t) ? ' by ' + workerOf(t) : ''}`, 'var(--done)']);
    if (t.status === 'in_progress' && t.agentAlive === false) tl.push([t.updatedAt, 'The agent\'s session ended while the card was in progress', 'var(--block)']);
    tl.sort((a, b) => String(b[0] || '').localeCompare(String(a[0] || '')));
    return head + `<div class="sb det">${(t.work || []).length ? `<div class="sec"><h4>Work sessions</h4>${t.work.map((w) => `<div class="wp"><span class="av">${avatar(w.name || '?', t.project)}</span><span>${esc(w.name || 'An agent')} · ${esc(when(w.from))} – ${w.to ? esc(when(w.to)) : 'now'}</span><span>${w.tokens ? fmtTok(w.tokens) + ' tok' : ''}</span></div>`).join('')}</div>` : ''}
        <div class="sec"><h4>Activity<span class="sp"></span><button class="lnk" data-decopen="${esc(t.project)}">All decisions of the project</button></h4><div class="tl">${tl.map(([at, text, c]) => `<div style="--tc:${c || 'var(--fnt)'}"><small>${esc(when(at))}</small>${esc(text)}</div>`).join('')}</div></div></div>`;
  }
  const lastRw = (t.reworks || []).length && t.status !== 'done' ? t.reworks[t.reworks.length - 1] : null;
  const noteTitle = t.status === 'blocked' ? 'Blocked because' : t.status === 'done' ? 'Result' : lastRw && lastRw.reason === t.note ? `Rework: what ${lastRw.from === 'review' ? 'the review found' : 'needs fixing'}` : `Latest note${workerOf(t) ? ' from ' + workerOf(t) : ''}`;
  const worked = (t.work || []).reduce((a, w) => a + ((w.to ? Date.parse(w.to) : Date.now()) - Date.parse(w.from) || 0), 0);
  const lastWork = (t.work || []).slice(-3).reverse();
  if (S.diff && S.diff.task === t.id) return head + `<div class="sb det">${diffHtml(t)}</div>`;
  // review findings: checklist items named in a finding (#3 or "item 3") get a marker in the description
  const fnd = t.findings || []; const refs = {};
  for (const f of fnd) for (const m of f.text.matchAll(/(?:#|\bitem\s+)(\d+)\b/gi)) { const n = Number(m[1]) - 1; (refs[n] = refs[n] || []).push(f); }
  let descHtml = t.description ? md(t.description, { task: t.id }) : '';
  if (Object.keys(refs).length) descHtml = descHtml.replace(/(<input type="checkbox" data-ck="(\d+)"[^>]*><span>[\s\S]*?<\/span>)/g, (m0, a, n) => (refs[n] ? a + refs[n].map((f) => `<span class="fref${f.fixed ? ' fixed' : ''}" title="${esc(f.id)}: ${esc(f.text)}">${esc(f.id)}</span>`).join('') : a));
  const spec = t.spec ? specCache[t.id + '|' + t.spec] : null;
  if (t.spec && !spec) loadSpec(t);
  const specLong = spec && spec.text && spec.text.split('\n').length > 12;
  const bp = budgetPct(t); const sc = scopeChangesOf(t);
  const since = sinceReview(t);
  const files = [...(t.files || [])].reverse().filter((f) => !(S.filesSince && since) || since.has(f.path));
  const stopped = t.status === 'in_progress' && t.agentAlive === false;
  const unchecked = checklistItemsUI(t.description).map((x, i) => (x.done ? null : i + 1)).filter(Boolean);
  return head + `<div class="sb det"><div class="dgrid"><div>
      ${t.note ? `<div class="sec"><h4>${esc(noteTitle)}</h4><div class="box note md" style="--pc:var(${t.status === 'blocked' || t.agentAlive === false ? '--block' : t.status === 'done' ? '--done' : lastRw && lastRw.reason === t.note ? '--rev' : '--todo'})">${md(t.note)}</div></div>` : ''}
      ${fnd.length ? `<div class="sec"><h4>Review findings<span class="chip">${openFindings(t).length} open</span><span class="sp"></span><span class="muted" style="font-size:12px;font-weight:400">${crit.total ? `checklist ${crit.done}/${crit.total} · ` : ''}findings ${openFindings(t).length} open</span></h4><div class="fnds">${[...fnd].reverse().map((f) => `<label class="fnd${f.fixed ? ' fixed' : ''}"><input type="checkbox" data-fnd="${esc(f.id)}" data-task="${esc(t.id)}" ${f.fixed ? 'checked' : ''} title="${f.fixed ? 'Mark as open again' : 'Mark as fixed'}"><span class="sev ${esc(f.severity)}">${esc(f.severity)}</span><span class="ft"><b>${esc(f.id)}</b> ${esc(f.text)}${f.file ? ` <code>${esc(f.file)}${f.line ? ':' + esc(f.line) : ''}</code>` : ''}<small>${esc(f.by || 'review')} · round ${esc(f.round || 1)}${f.fixed ? ` · fixed${f.fixedBy ? ' by ' + esc(f.fixedBy) : ''}` : ''}</small></span></label>`).join('')}</div></div>` : ''}
      ${t.spec ? `<div class="sec"><h4>Specification<span class="chip" title="${esc(t.spec)}">${esc(t.spec)}</span>${specLong ? `<span class="sp"></span><button class="lnk" data-specopen>${S.specOpen ? 'Show less' : 'Show all'}</button>` : ''}</h4>${!spec ? '<div class="muted">Loading…</div>' : spec.error ? `<div class="muted">${esc(spec.error)}</div>` : `<div class="md spec${specLong && !S.specOpen ? ' clamp' : ''}">${md(spec.text)}</div>`}</div>` : ''}
      <div class="sec"><h4>Description${crit.total ? `<span class="chip">${crit.done} of ${crit.total} done</span>` : ''}</h4>${t.description ? `<div class="md">${descHtml}</div>` : '<div class="muted">No description yet. Agents add one when they plan the card; you can write one with Edit.</div>'}</div>
      ${kids.length ? `<div class="sec"><h4>Subtasks<span class="chip">${kids.filter((k) => k.status === 'done').length} of ${kids.length} done</span></h4><div class="subt">${sortFor('todo', [...kids]).map((k) => `<button data-sel="${esc(k.id)}"><i style="background:var(${STATUS[k.status].c})"></i>${esc(k.id)} ${esc(k.title)}<small>${namesOf(k).length ? esc(namesOf(k).map(shownName).join(', ')) : ''}${tokTotal(k) ? ' · ' + fmtTok(tokTotal(k)) + ' tok' : ''}</small></button>`).join('')}</div></div>` : ''}
      ${qOpen.length ? `<div class="sec"><h4>Open questions</h4>${qOpen.map((q) => qHtml(q, { inDetail: true, waiting: waitingFor(q) })).join('')}</div>` : ''}
      ${decisions.length ? `<div class="sec"><h4>Decisions</h4>${decisions.map((q) => { const d = q.decision || (q.dismissed ? 'dismissed' : 'answer'); const shown = d === 'submit' ? q.answer : d === 'option' ? q.chosenOption : d === 'accept' ? 'Accepted' + (q.recommendation ? ': ' + q.recommendation : '') : d === 'reject' ? 'Rejected' : d === 'dismissed' ? 'Dismissed' : q.comment || q.answer; return `<div class="dec"><small>${esc(q.id)} · ${esc(q.askedBy || 'agent')} asked · ${q.answeredBy ? `closed by ${esc(q.answeredBy)}` : 'answered'} ${esc(when(q.answeredAt))}${q.answeredBy ? '' : q.delivered ? ' · received' : ' · not picked up yet'}${sc.includes(q) ? ' · <span class="xchip violet">changed during work</span>' : ''}</small><b>${esc(q.question)}</b><span><span class="badge ${esc(d)}">${esc(DECISION[d] || 'Answered')}</span> ${esc(shown || '')}${q.comment && d !== 'answer' ? ' — ' + esc(q.comment) : ''}</span></div>`; }).join('')}</div>` : ''}
    </div><div>
      <div class="box"><dl class="dl">
        <dt>Status</dt><dd><span class="pill" style="--pc:var(${col.c})">${col.label}</span><span class="muted" style="font-size:12px">${esc(durShort(colAge(t).age))}</span></dd>
        <dt>Assigned to</dt><dd class="asgd">${namesOf(t).length ? namesOf(t).map((n) => `<span class="who1"><span class="av">${avatar(n, t.project)}</span>${esc(shownName(n))}${n !== ME && isPaused(t.project, n) ? ' <span class="xchip pause">paused</span>' : ''}</span>`).join('') : '<span class="muted">Nobody</span>'}<button class="lnk" data-asgopen="${esc(t.id)}" aria-expanded="${S.assignOpen === t.id}">${S.assignOpen === t.id ? 'Close' : 'Change'}</button></dd>
        ${userSet(t) || (workerOf(t) && t.status === 'in_progress' && !namesOf(t).some((n) => nameK(n) === nameK(workerOf(t)))) ? `<div class="asgnote">${userSet(t) ? 'Set by you. Agents keep this.' : ''}${workerOf(t) && t.status === 'in_progress' && !namesOf(t).some((n) => nameK(n) === nameK(workerOf(t))) ? ` ${esc(workerOf(t))} is working on it.` : ''}</div>` : ''}
        <dt>Tokens</dt><dd title="≈ ${money(costTotal(t))} at API prices${t.usage && t.usage.subTokens ? ', including subtasks' : ''}">${tokTotal(t) ? `${fmtTok(tokTotal(t))} · ${money(costTotal(t))}` : '–'}${t.budget ? ` <span class="xchip ${bp >= 100 ? 'red' : bp >= 80 ? 'amber' : ''}" title="Budget ${fmtTok(t.budget)} tokens">${bp} % of ${fmtTok(t.budget)}</span>` : ''}</dd>
        ${t.tests ? `<dt>Tests</dt><dd title="${esc(t.tests.cmd)}"><span class="tmark ${t.tests.ok ? 'ok' : 'bad'}">${t.tests.ok ? '✓ passed' : '✗ failed'}</span><span class="muted">${t.tests.summary ? esc(t.tests.summary) + ' · ' : ''}${esc(time(Date.parse(t.tests.at)))}</span></dd>` : ''}
        ${(t.dependsOn || []).length ? `<dt>Waits for</dt><dd>${t.dependsOn.map((id) => { const d = taskById(id); return `<button class="chip" data-sel="${esc(id)}" data-dep="${esc(id)}" title="${esc(d ? d.title : id)}">${d && d.status === 'done' ? '✓ ' : ''}${esc(id)}</button>`; }).join(' ')}</dd>` : ''}
        ${worked >= 60000 ? `<dt>Worked</dt><dd>${hm(worked)}</dd>` : ''}
        ${(t.reworks || []).length ? `<dt>Rework</dt><dd><span class="rework">↺ ${t.reworks.length} round${t.reworks.length > 1 ? 's' : ''}</span></dd>` : ''}
        <dt>Created</dt><dd title="${esc(t.createdAt)}">${esc(when(t.createdAt))}</dd>
        ${t.planned ? `<dt>Plan</dt><dd><button class="lnk" data-planq="${esc(t.planned)}" style="padding:0">Waits for your approval (${esc(t.planned)})</button></dd>` : ''}
        ${conflictsOf(t).length ? `<dt>File conflict</dt><dd style="flex-direction:column;align-items:flex-start;white-space:normal">${conflictsOf(t).map((c) => `<span><code>${esc(c.path)}</code> also on <button class="chip" data-sel="${esc(c.with)}">${esc(c.with)}</button>${c.by ? ' ' + esc(c.by) : ''}</span>`).join('')}</dd>` : ''}
        ${t.committed ? `<dt>Committed</dt><dd title="${esc(t.committed.hash)}"><code>${esc(String(t.committed.hash).slice(0, 7))}</code> ${esc(when(t.committed.at))}</dd>` : ''}
        ${t.release ? `<dt>Release</dt><dd>${esc(t.release)}</dd>` : ''}
      </dl></div>
      ${S.assignOpen === t.id ? assignPickerHtml(t) : ''}
      ${stopped ? `<div class="box sec stopbox"><h4>Where it stopped</h4>${t.note ? `<div>${esc(t.note)}</div>` : ''}${unchecked.length ? `<div class="muted">Open checklist items: ${unchecked.join(', ')}</div>` : ''}${(t.files || []).length ? `<div class="muted">Last files: ${(t.files || []).slice(-5).reverse().map((f) => esc(f.path.split('/').pop())).join(', ')}</div>` : ''}${openFindings(t).length ? `<div class="muted">Open findings: ${openFindings(t).map((f) => esc(f.id)).join(', ')}</div>` : ''}</div>` : ''}
      ${tst ? `<button class="box" data-dtab="tests" style="text-align:left;width:100%;color:inherit"><div class="sec"><h4>User tests${tst.round > 1 ? ` · round ${tst.round}` : ''}<span class="sp"></span>${tst.q.status === 'open' ? '<span class="wchip">waits for you</span>' : ''}</h4><div class="score"><span><b>${tst.passed}</b> of ${tst.total} passed${tst.open ? ` · ${tst.open} open` : ''}</span><span class="sbar"><i style="width:${tst.passed / tst.total * 100}%;background:var(--done)"></i><i style="width:${tst.open / tst.total * 100}%;background:var(--doing)"></i></span></div></div></button>` : ''}
      ${(t.files || []).length ? `<div class="box sec"><h4>Changes<span class="chip">${(t.files || []).length} file${(t.files || []).length > 1 ? 's' : ''}</span><span class="sp"></span>${since ? `<span class="seg"><button class="${S.filesSince ? '' : 'on'}" data-fsince="0">All</button><button class="${S.filesSince ? 'on' : ''}" data-fsince="1" title="Changed since the last review">Since review ${since.size}</button></span>` : ''}</h4>
        <div class="files">${files.length ? files.slice(0, 60).map((f) => `<div class="file">${since && since.has(f.path) ? '<i class="dot" title="Changed since the last review"></i>' : '<i></i>'}<span title="${esc(f.path)}">${esc(f.path)}</span><small>${esc(time(Date.parse(f.at)))}</small><button class="lnk" data-diff="${esc(f.path)}">Diff</button></div>`).join('') : '<div class="muted">Nothing changed since the last review.</div>'}</div></div>` : ''}
      ${lastWork.length ? `<div class="box sec"><h4>Work sessions<span class="sp"></span>${(t.work || []).length > 3 ? '<button class="lnk" data-dtab="act">All</button>' : ''}</h4>${lastWork.map((w) => `<div class="wp"><span class="av">${avatar(w.name || '?', t.project)}</span><span>${esc(w.name || 'An agent')} · ${esc(when(w.from))} – ${w.to ? esc(time(Date.parse(w.to))) : 'now'}</span><span>${w.tokens ? fmtTok(w.tokens) + ' tok' : ''}</span></div>`).join('')}</div>` : ''}
    </div></div></div>`;
}

// spec sections and diffs come from the board server (read from the project, 0 tokens)
export const specCache = {};

export function loadSpec(t) {
  const key = t.id + '|' + t.spec; if (specCache[key] || loadSpec.busy[key]) return; loadSpec.busy[key] = true;
  fetch(`/api/spec?task=${encodeURIComponent(t.id)}`).then((r) => r.json()).then((j) => { specCache[key] = j; }).catch(() => { specCache[key] = { error: 'The spec could not be loaded.' }; }).finally(() => { delete loadSpec.busy[key]; if (S.side === 'detail' && S.sel === t.id) renderSide(); });
}

export const checklistItemsUI = (desc) => String(desc || '').split('\n').filter((l) => /^\s*[-*+]\s+\[( |x|X)\]\s+/.test(l)).map((l) => ({ done: !/\[ \]/.test(l) }));

export function diffHtml(t) {
  const d = S.diff;
  const body = !d.data ? '<div class="muted">Loading…</div>' : d.data.error ? `<div class="muted">${esc(d.data.error)}</div>` : !d.data.diff ? `<div class="muted">${esc(d.data.note || 'No changes.')}</div>`
    : `<pre class="diff">${d.data.diff.replace(/\n+$/, '').split('\n').slice(0, 3000).map((l) => `<span class="${/^\+(?!\+\+)/.test(l) ? 'add' : /^-(?!--)/.test(l) ? 'del' : /^@@/.test(l) ? 'hunk' : ''}">${esc(l) || ' '}</span>`).join('\n')}</pre>`;
  return `<div class="diffh"><button class="btn sm" data-diffback>← Back</button><b>${esc(d.file)}</b><span class="muted">changes against the last commit</span></div>${body}`;
}

/** "User tests" tab: one round at a time; the open one to test, older ones with their result. */
export function userTestsHtml(plans, t) {
  const n = plans.length;
  let ri = S.round[t.id]; if (ri == null || ri >= n) ri = n - 1;
  const q = plans[ri]; const qid = esc(q.id); const all = tpIds(q);
  const tabs = n > 1 ? `<span class="seg">${plans.map((p, i) => `<button class="${i === ri ? 'on' : ''}" data-round="${i}">Round ${i + 1}${p.status !== 'open' ? (p.dismissed ? ' · skipped' : p.answerContext && (p.answerContext.open || []).length ? ` · ${(p.answerContext.passed || []).length}/${p.answerContext.total || '?'}` : ' ✓') : ''}</button>`).join('')}</span>` : '';
  const score = (ok, open) => `<div class="score"><span><b>${ok}</b> of ${all.length} passed${open ? ` · ${open} open` : ''}</span><span class="sbar"><i style="width:${ok / all.length * 100}%;background:var(--done)"></i><i style="width:${open / all.length * 100}%;background:var(--doing)"></i></span></div>`;
  if (q.status === 'open' && pending[q.id]) return `<div class="tph">${tabs}</div>${qHtml(q, { inDetail: true })}`;
  if (q.status === 'open') {
    const d = draftFor(q); const ok = d.passed.filter((x) => all.includes(x)).length; const op = (d.open || []).filter((x) => all.includes(x) && !d.passed.includes(x)).length; const rest = all.length - ok - op;
    return `<div class="tph">${tabs}<span style="font-size:13px;color:var(--mut)">${esc(q.askedBy || 'The agent')} asks you to test${waitingFor(q) ? ' · <span class="wchip">agent waiting</span>' : ''}</span>${score(ok, op)}</div>
        ${q.spec.details ? `<div class="md">${md(q.spec.details)}</div>` : ''}
        <div>${tpRows(q, (id) => (d.passed.includes(id) ? 'ep' : (d.open || []).includes(id) ? 'eo' : 'e'))}</div>
        <div class="tpfoot" data-drop="${qid}"><textarea class="tpc" data-qtext="${qid}" placeholder="What did not work? One comment for all open points (optional, ⌘/Ctrl+Enter sends); drop or paste screenshots">${esc(qDrafts[q.id] || '')}</textarea>${attDraftHtml(q.id)}${DROP_NOTE}
          <div class="tpa"><span class="muted" style="font-size:12.5px">${rest ? `${rest} not checked yet, sent as open if you send now.` : 'Every point is checked.'}</span><span class="sp"></span>${attBtn(q.id)}<button class="lnk" data-qdismiss="${qid}" title="Tell the agent you won't test this">Skip</button><button class="btn sm" data-tpall="${qid}">${ok === all.length ? 'Clear all' : 'Mark all as passed'}</button><button class="btn sm pri" data-qsubmit="${qid}">Send test results</button></div></div>`;
  }
  const c = q.answerContext || {}; const passed = c.passed || [];
  const openN = q.dismissed ? 0 : (c.total || all.length) - passed.length;
  return `<div class="tph">${tabs}<span style="font-size:13px;color:var(--mut)">${q.dismissed ? 'Skipped' : q.answeredBy ? `Tested by ${esc(q.answeredBy)}` : 'Sent'} ${esc(when(q.answeredAt))} · ${q.answeredBy ? `<button class="lnk" data-qreopen="${qid}">Change</button>` : q.delivered ? `✓ received by ${esc(q.askedBy || 'the agent')}` : `waiting for ${esc(q.askedBy || 'the agent')} <button class="lnk" data-qreopen="${qid}">Change</button>`}</span>${score(passed.length, openN)}</div>
      <div>${tpRows(q, (id) => (passed.includes(id) ? 'p' : q.dismissed ? '' : 'o'))}</div>
      ${c.comment ? `<blockquote class="tpq">${esc(c.comment)}</blockquote>` : ''}${attViewHtml(q.project, q.attachments)}`;
}

/** Wires this part of the page: event handlers, timers. main.js calls it once, in page order. */
export function setup() {
  loadSpec.busy = {};
}
