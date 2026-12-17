/**
 * Questions in the Inbox and their answer forms.
 */
import { qInput, esc, S, state, KIND_LABEL, pending, qDrafts, STRUCTURED_KINDS, qAtt, DECISION } from './core.js';
import { avatar, ago, colorFor, time } from './helpers.js';
import { attDraftHtml, DROP_NOTE, attBtn, attViewHtml } from './attachments.js';
import { notesHtml, notesWaiting } from './notes.js';
import { winButtons } from './inbox-window.js';
import { mdi, md } from './messages.js';
import { taskById, openQuestions, inProject, laterQuestions } from './views.js';
import { needsCards } from './traces.js';

export const optOf = (o) => (typeof o === 'string' ? { label: o, type: 'neutral', recommended: false } : o);

export function draftFor(q) {
  if (qInput[q.id] && qInput[q.id].kind === q.kind) return qInput[q.id];
  const sp = q.spec || {}; const d = { kind: q.kind };
  if (q.kind === 'MultiChoice') d.selected = [];
  if (q.kind === 'Checklist') d.checked = (sp.items || []).filter((i) => i.checked).map((i) => i.label);
  if (q.kind === 'Form') { d.values = {}; for (const f of sp.fields || []) d.values[f.name] = f.default ?? (f.type === 'boolean' ? false : ''); }
  if (q.kind === 'Range') d.value = sp.default ?? sp.recommended ?? sp.min;
  if (q.kind === 'DateTime') d.value = sp.default || '';
  if (q.kind === 'Ranking') d.order = [...(sp.items || [])];
  if (q.kind === 'TestPlan') { d.passed = []; d.open = []; }
  qInput[q.id] = d; return d;
}

export function contextFor(q) {
  const d = draftFor(q); const sp = q.spec || {};
  switch (q.kind) {
    case 'MultiChoice':
      if (sp.min && d.selected.length < sp.min) throw new Error(`Choose at least ${sp.min}`);
      if (sp.max && d.selected.length > sp.max) throw new Error(`Choose at most ${sp.max}`);
      return { selected: d.selected };
    case 'Checklist': return { checked: d.checked };
    case 'Form':
      for (const f of sp.fields || []) if (f.required && (d.values[f.name] === '' || d.values[f.name] == null)) throw new Error(`${f.label} is required`);
      return { values: d.values };
    case 'Range': return { value: Number(d.value) };
    case 'DateTime': if (!d.value) throw new Error('Pick a value first'); return { value: d.value };
    case 'Ranking': return { order: d.order };
    case 'TestPlan': return { passed: d.passed };
    default: return {};
  }
}

/** Rows of a test plan: Pass / Open per point. Editable while the plan is open, read-only with the result afterwards. */
export function tpRows(q, state) {
  const qid = esc(q.id);
  return (q.spec.sections || []).map((sec, i) => {
    const ids = sec.items.map((it, j) => `${i + 1}.${j + 1}`);
    const ok = ids.filter((id) => state(id) === 'p' || state(id) === 'ep').length;
    return `<div class="tsec">${sec.title ? `<h5>${i + 1}. ${mdi(sec.title)}<span>${ok}/${ids.length}</span></h5>` : ''}${sec.items.map((it, j) => {
      const id = `${i + 1}.${j + 1}`; const st = state(id); const edit = st === 'ep' || st === 'eo' || st === 'e';
      const on = st === 'p' || st === 'ep' ? 'p' : st === 'o' || st === 'eo' ? 'o' : '';
      const ctl = edit ? `<span class="pf"><button class="p${on === 'p' ? ' on' : ''}" data-tpset="${qid}" data-id="${id}" data-v="p">Pass</button><button class="o${on === 'o' ? ' on' : ''}" data-tpset="${qid}" data-id="${id}" data-v="o">Open</button></span>`
        : on ? `<span class="pf"><span class="${on}">${on === 'p' ? 'Passed' : 'Open'}</span></span>` : '<span></span>';
      return `<div class="ti${on === 'p' ? ' pass' : on === 'o' ? ' open' : ''}"><span class="tn">${id}</span><span>${mdi(it.label)}${it.hint ? `<small>${mdi(it.hint).replace(/\n/g, '<br>')}</small>` : ''}</span>${ctl}</div>`;
    }).join('')}</div>`;
  }).join('');
}

export const tpIds = (q) => { const all = []; (q.spec.sections || []).forEach((sec, i) => sec.items.forEach((it, j) => all.push(`${i + 1}.${j + 1}`))); return all; };

export function componentHtml(q, keys) {
  const sp = q.spec || {}; const inp = draftFor(q); const qid = esc(q.id);
  switch (q.kind) {
    case 'MultiChoice': {
      const lim = sp.min || sp.max ? `<div class="hint">Choose ${sp.min ? `at least ${sp.min}` : ''}${sp.min && sp.max ? ' and ' : ''}${sp.max ? `at most ${sp.max}` : ''}</div>` : '';
      return `<div class="opts${(sp.options || []).some((o) => o.description) ? '' : ' inline'}">${(sp.options || []).map((o, i) => `<button class="opt t-neutral${inp.selected.includes(o.label) ? ' sel' : ''}" data-mc="${qid}" data-i="${i}">
          <b><span class="tick"></span>${esc(o.label)}</b>${o.description ? `<small>${mdi(o.description).replace(/\n/g, '<br>')}</small>` : ''}${o.recommended ? '<span class="rb">Recommended</span>' : ''}${keys && i < 9 ? `<span class="kbd k">${i + 1}</span>` : ''}</button>`).join('')}</div>${lim}`;
    }
    case 'Checklist':
      return `<div class="checks">${(sp.items || []).map((it, i) => `<label><input type="checkbox" data-cl="${qid}" data-i="${i}" ${inp.checked.includes(it.label) ? 'checked' : ''}> ${esc(it.label)}</label>`).join('')}</div>`;
    case 'Form':
      return `<div class="form">${(sp.fields || []).map((f) => {
        const v = inp.values[f.name]; const attrs = `data-ff="${qid}" data-name="${esc(f.name)}"`;
        if (f.type === 'boolean') return `<label class="bool"><input type="checkbox" ${attrs} ${v ? 'checked' : ''}> ${esc(f.label)}${f.required ? '<span class="req">*</span>' : ''}</label>`;
        let ctl;
        if (f.type === 'select') ctl = `<select ${attrs}><option value="">—</option>${(f.options || []).map((o) => `<option ${v === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
        else if (f.type === 'textarea') ctl = `<textarea ${attrs} placeholder="${esc(f.placeholder || '')}">${esc(v ?? '')}</textarea>`;
        else ctl = `<input type="${f.type === 'number' ? 'number' : 'text'}" ${attrs} value="${esc(v ?? '')}" placeholder="${esc(f.placeholder || '')}">`;
        return `<label><span>${esc(f.label)}${f.required ? '<span class="req">*</span>' : ''}</span>${ctl}</label>`;
      }).join('')}</div>`;
    case 'Range':
      return `<div class="range"><div class="top"><span class="val" data-rgval="${qid}">${esc(inp.value)}<small>${esc(sp.unit || '')}</small></span><span class="sp"></span>${sp.recommended != null ? `<button class="btn sm" data-rgrec="${qid}">Recommended: ${esc(sp.recommended)}${esc(sp.unit ? ' ' + sp.unit : '')}</button>` : ''}</div>
          <input type="range" min="${esc(sp.min)}" max="${esc(sp.max)}" step="${esc(sp.step || 1)}" value="${esc(inp.value)}" data-rg="${qid}" aria-label="${esc(q.question)}"><div class="scale"><span>${esc(sp.min)}</span><span>${esc(sp.max)}</span></div></div>`;
    case 'DateTime': {
      const type = sp.mode === 'time' ? 'time' : sp.mode === 'datetime' ? 'datetime-local' : 'date';
      return `<input type="${type}" data-dt="${qid}" value="${esc(inp.value || '')}" ${sp.min ? `min="${esc(sp.min)}"` : ''} ${sp.max ? `max="${esc(sp.max)}"` : ''} aria-label="${esc(q.question)}">`;
    }
    case 'TestPlan': {
      const all = tpIds(q); const done = inp.passed.filter((x) => all.includes(x)).length;
      return `<div class="tp"><div class="tp-top"><span class="tp-bar"><i style="width:${all.length ? Math.round(done / all.length * 100) : 0}%"></i></span><span>${done} of ${all.length} passed</span>
            <button class="lnk" data-tpall="${qid}">${done === all.length ? 'Clear all' : 'Mark all as passed'}</button></div>${tpRows(q, (id) => (inp.passed.includes(id) ? 'ep' : (inp.open || []).includes(id) ? 'eo' : 'e'))}</div>`;
    }
    case 'Ranking':
      return `<div class="rank">${inp.order.map((it, i) => `<div><b>${i + 1}</b><span>${esc(it)}</span><button data-rkup="${qid}" data-i="${i}" ${i === 0 ? 'disabled' : ''} title="Move up">↑</button><button data-rkdown="${qid}" data-i="${i}" ${i === inp.order.length - 1 ? 'disabled' : ''} title="Move down">↓</button></div>`).join('')}</div>`;
    default: return '';
  }
}

export function qHtml(q, opts = {}) {
  const task = q.taskId && taskById(q.taskId);
  const keys = !!opts.keys;
  const meta = `<div class="meta">${q.blocking && q.status === 'open' ? '<span class="xchip red" title="The agent cannot continue without this answer">blocks work</span>' : ''}${q.askedBy ? `<span class="av">${avatar(q.askedBy, q.project)}</span>${esc(q.askedBy)}` : ''}<span class="chip">${esc(q.id)}</span>${q.externalId ? `<span class="chip" title="Id from the agent's list or file">${esc(q.externalId)}</span>` : ''}
      ${S.project === '__all' && state.projects[q.project] ? `<span class="chip">${esc(state.projects[q.project].name)}</span>` : ''}${task && !opts.inDetail ? `<button class="chip" data-sel="${esc(task.id)}" title="${esc(task.title)}">${esc(task.id)}</button>` : ''}
      ${opts.waiting ? '<span class="wchip" title="The agent is waiting for this answer and continues as soon as you answer">agent waiting</span>' : ''}<span class="when">${esc(q.status === 'open' ? (q.later ? 'for later · parked ' + ago(q.later) : KIND_LABEL[q.kind || 'Decision'] + ' · ' + ago(q.createdAt)) : '')}</span></div>`;
  const rec = q.recommendation ? `<div class="rec md"><b>Recommendation</b>${md(q.recommendation)}</div>` : ''; // 1.21: Markdown like card descriptions
  if (q.status === 'open' && pending[q.id]) {
    const p = pending[q.id];
    return p.error
      ? `<div class="q">${meta}<h3>${esc(q.question)}</h3><div class="state err"><span>✕</span><div>Could not send “${esc(p.label)}”<small>${esc(p.error)}</small></div></div>
            <div class="row"><button class="lnk" data-qedit="${esc(q.id)}">Edit answer</button><span class="sp"></span><button class="btn sm pri" data-qretry="${esc(q.id)}">Retry</button></div></div>`
      : `<div class="q">${meta}<h3>${esc(q.question)}</h3><div class="state"><span class="spin"></span><div>Sending “${esc(p.label)}”…</div></div></div>`;
  }
  if (q.status === 'open') {
    const kind = q.kind || 'Decision'; const sp = q.spec || {};
    const head = `<div class="q${keys ? ' big' : ''}"${kind !== 'Info' ? ` data-drop="${esc(q.id)}"` : ''}>${meta}<h3>${esc(q.question)}</h3>${q.details ? `<div class="md">${md(q.details)}</div>` : ''}`;
    const del = `<button class="lnk${S.confirmQDelete === q.id ? ' danger' : ''}" data-qdelete="${esc(q.id)}" title="Remove without telling the agent (e.g. a duplicate)">${S.confirmQDelete === q.id ? 'Click again to delete' : 'Delete'}</button>`;
    const park = q.later
      ? `<button class="lnk" data-qunlater="${esc(q.id)}" title="Move back to the inbox">Back to inbox</button>`
      : `<button class="lnk" data-qlater="${esc(q.id)}" title="Move to the Later tab; the agent is told once not to wait for it${keys ? ' (L)' : ''}">For later</button>`;
    const dismiss = `${park}<button class="lnk" data-qdismiss="${esc(q.id)}" title="Tell the agent you won't answer this">Dismiss</button>`;
    if (kind === 'Info') return `${head}${sp.text ? `<div class="info md">${md(sp.text)}</div>` : ''}<div class="row">${del}<span class="sp"></span><button class="btn sm pri" data-qack="${esc(q.id)}">Got it</button></div></div>`;
    const comment = `<textarea data-qtext="${esc(q.id)}" placeholder="${kind === 'TestPlan' ? 'What did not work? Notes on the open points (optional, ⌘/Ctrl+Enter sends)' : 'Optional comment (⌘/Ctrl+Enter sends)'}">${esc(qDrafts[q.id] || '')}</textarea>`;
    if (STRUCTURED_KINDS.includes(kind)) return `${head}${componentHtml(q, keys)}${comment}${attDraftHtml(q.id)}${DROP_NOTE}<div class="row">${attBtn(q.id)}${dismiss}${del}<span class="sp"></span><button class="btn sm pri" data-qsubmit="${esc(q.id)}">${kind === 'TestPlan' ? 'Send test results' : 'Send'}</button></div></div>`;
    const decide = q.recommendation ? `<div class="opts inline"><button class="opt t-accept" data-qdecide="accept" data-q="${esc(q.id)}"><b>${esc(sp.acceptLabel || 'Accept')}</b>${keys ? '<span class="kbd k">A</span>' : ''}</button><button class="opt t-reject" data-qdecide="reject" data-q="${esc(q.id)}"><b>${esc(sp.rejectLabel || 'Reject')}</b>${keys ? '<span class="kbd k">R</span>' : ''}</button></div>` : '';
    const options = (q.options || []).map(optOf);
    const optHtml = options.length ? `<div class="opts${options.some((o) => o.description) ? '' : ' inline'}">${options.map((o, i) => `<button class="opt t-${esc(o.type || 'neutral')}" data-qopt="${esc(q.id)}" data-i="${i}"><b>${esc(o.label)}</b>${o.description ? `<small>${mdi(o.description).replace(/\n/g, '<br>')}</small>` : ''}${o.recommended ? '<span class="rb">Recommended</span>' : ''}${keys && i < 9 ? `<span class="kbd k">${i + 1}</span>` : ''}</button>`).join('')}</div>` : '';
    return `${head}${rec}${decide}${optHtml}
        <textarea data-qtext="${esc(q.id)}" placeholder="${q.recommendation ? 'Comment for Accept / Reject, or your own answer' : 'Type an answer'} (⌘/Ctrl+Enter sends as answer)">${esc(qDrafts[q.id] || '')}</textarea>${attDraftHtml(q.id)}${DROP_NOTE}
        <div class="row">${attBtn(q.id)}${dismiss}${del}<span class="sp"></span>${kind === 'Confirm' ? `<button class="btn sm" data-qsend="${esc(q.id)}" data-qsendfor="${esc(q.id)}" ${(qDrafts[q.id] || '').trim() || (qAtt[q.id] || []).length ? '' : 'disabled'} title="Accept / Reject send the text as a comment; this sends it as your own answer">Send as my answer</button>` : `<button class="btn sm pri" data-qsend="${esc(q.id)}">Send answer</button>`}</div></div>`;
  }
  const d = q.decision || (q.dismissed ? 'dismissed' : 'answer');
  const badgeCls = d === 'option' ? 'opt-' + (((q.options || []).map(optOf).find((o) => o.label === q.chosenOption) || {}).type || 'neutral') : d;
  const shown = d === 'submit' ? String(q.answer || '').replace(/\nAttached files \(open them with Read\):.*$/s, '') : d === 'acknowledge' ? '' : d === 'option' ? (q.chosenOption || '') + (q.comment ? ` — ${q.comment}` : '') : (q.comment || (d === 'answer' ? q.answer : ''));
  if (q.delivered) {
    return `<div class="q compact">${meta.replace('<span class="when"></span>', `<span class="when">✓ received ${esc(ago(q.deliveredAt || q.answeredAt))}</span>`)}<h3>${esc(q.question)}</h3>
        <div class="ans"><span class="badge ${esc(badgeCls)}">${esc(DECISION[d] || 'Answered')}</span>${shown ? `<span>${esc(shown)}</span>` : ''}</div>${attViewHtml(q.project, q.attachments)}
        <div class="row"><span class="sp"></span><button class="lnk" data-qreopen="${esc(q.id)}">Reopen</button><button class="lnk" data-qhide="${esc(q.id)}">Hide</button></div></div>`;
  }
  return `<div class="q compact">${meta.replace('<span class="when"></span>', `<span class="when">${q.answeredBy ? 'closed by ' + esc(q.answeredBy) : 'answered'} ${esc(ago(q.answeredAt))}</span>`)}<h3>${esc(q.question)}</h3>
      <div class="ans"><span class="badge ${esc(badgeCls)}">${esc(DECISION[d] || 'Answered')}</span>${shown ? `<span>${esc(shown)}</span>` : ''}</div>${attViewHtml(q.project, q.attachments)}
      <div class="state"><span class="spin"></span><div>Waiting for ${esc(q.askedBy || 'the agent')} to pick it up<small>A waiting agent gets it right away; otherwise it arrives with the agent's next step or your next message to it.</small></div></div>
      <div class="row"><button class="lnk" data-qreopen="${esc(q.id)}" title="Change the answer before the agent takes it">Change answer</button><span class="sp"></span>
        <button class="lnk" data-qreceived="${esc(q.id)}" title="The agent already has this answer">Mark as received</button><button class="lnk" data-qhide="${esc(q.id)}" title="Remove from the board">Remove</button></div></div>`;
}

export const waitingFor = (q) => (state.waiters || []).some((w) => w.askerPid && w.askerPid === q.askerPid);

export const acceptableQs = () => openQuestions().filter((q) => !pending[q.id] && q.recommendation && !STRUCTURED_KINDS.includes(q.kind) && q.kind !== 'Info');

export function testRow(q) {
  const task = q.taskId && taskById(q.taskId);
  const all = tpIds(q); const d = draftFor(q); const done = d.passed.filter((x) => all.includes(x)).length;
  const plans = task ? (state.questions || []).filter((x) => x.taskId === task.id && x.kind === 'TestPlan' && !x.hidden) : [];
  const exp = S.texp === q.id && !task;
  return `<div class="trow"><div><div class="meta">${q.askedBy ? `<span class="av">${avatar(q.askedBy, q.project)}</span>${esc(q.askedBy)}` : ''}${S.project === '__all' && state.projects[q.project] ? `<span class="chip"><i style="background:${colorFor(q.project)}"></i>${esc(state.projects[q.project].name)}</span>` : ''}${task ? `<button class="chip" data-sel="${esc(task.id)}" title="${esc(task.title)}">${esc(task.id)}</button>` : ''}${plans.length > 1 ? `<span>round ${plans.length}</span>` : ''}${waitingFor(q) ? '<span class="wchip">agent waiting</span>' : ''}<span>${esc(ago(q.createdAt))}</span></div>
      <h3>${esc(q.question)}</h3>${task ? `<p>${esc(task.title)}</p>` : ''}</div>
      <div class="score"><span>${done ? `<b>${done}</b> of ${all.length} passed` : `${all.length} points, not started`}</span><span class="sbar"><i style="width:${all.length ? done / all.length * 100 : 0}%;background:var(--done)"></i></span></div>
      ${task ? `<button class="btn pri" data-seltests="${esc(task.id)}">${done ? 'Continue testing' : 'Start testing'}</button>` : `<button class="btn${exp ? '' : ' pri'}" data-texp="${esc(q.id)}">${exp ? 'Close' : done ? 'Continue testing' : 'Start testing'}</button>`}
      ${exp ? qHtml(q, { waiting: waitingFor(q) }) : ''}</div>`;
}

export function inboxHtml() {
  const qs = (state.questions || []).filter((q) => !q.hidden && inProject(q.project));
  const open = openQuestions();
  const sent = qs.filter((q) => q.status !== 'open' && !q.delivered).sort((a, b) => (b.answeredAt || '').localeCompare(a.answeredAt || ''));
  const history = qs.filter((q) => q.status !== 'open' && q.delivered).sort((a, b) => (b.deliveredAt || b.answeredAt || '').localeCompare(a.deliveredAt || a.answeredAt || '')).slice(0, 30);
  const waiters = (state.waiters || []).filter((w) => inProject(w.project));
  const acc = acceptableQs();
  const focus = S.inboxMode === 'focus';
  const isTest = (q) => q.kind === 'TestPlan' && !pending[q.id];
  const tests = open.filter(isTest); const questions = open.filter((q) => !isTest(q));
  const cards = needsCards();
  const f = S.ifilter;
  const later = laterQuestions();
  const flist = f === 'later' ? later : f === 'tests' ? tests : f === 'questions' ? questions : f === 'cards' || f === 'notes' ? [] : open;
  S.focusIdx = Math.min(S.focusIdx, Math.max(0, flist.length - 1));
  const sup = Object.entries(state.waitSupport || {});
  let body;
  if (f === 'notes') body = notesHtml();
  else if (focus && f !== 'cards') body = flist.length ? qHtml(flist[S.focusIdx], { keys: true, waiting: waitingFor(flist[S.focusIdx]) }) : '';
  else body = (f !== 'questions' && f !== 'cards' && f !== 'later' && tests.length ? `<div class="qsec">Tests <span>${tests.length}</span></div><div class="tlist">${tests.map(testRow).join('')}</div>` : '')
    + (f !== 'tests' && f !== 'cards' && f !== 'later' && questions.length ? `<div class="qsec">Questions <span>${questions.length}</span></div><div class="qgrid">${questions.map((q) => qHtml(q, { waiting: waitingFor(q) })).join('')}</div>` : '')
    + (f === 'later' && later.length ? `<div class="qsec">For later <span>${later.length}</span></div><div class="qgrid">${later.map((q) => qHtml(q)).join('')}</div>` : '')
    + ((f === 'all' || f === 'cards') && cards.length ? `<div class="qsec">Cards <span>${cards.length}</span></div><div class="tlist">${cards.map(([t, k, why]) => `<button class="trow ncard" data-sel="${esc(t.id)}" title="Open ${esc(t.id)}"><i style="background:var(${k === 'blocked' || k === 'stopped' || k === 'conflict' ? '--block' : k === 'review' ? '--rev' : '--doing'})"></i><span class="chip">${esc(t.id)}</span><b>${esc(t.title)}</b><span class="muted">${esc(why)}</span></button>`).join('')}</div>` : '');
  const emptyTxt = f === 'later' ? 'Nothing parked. Use For later on a question to move it here.' : f === 'cards' ? 'No card needs you right now.' : f === 'tests' ? 'No tests wait for you.' : f === 'questions' ? 'No open questions.' : 'Nothing waits for you. New questions and test plans show up here; agents get your answers on their next step.';
  return `<div class="sh"><h2>Inbox</h2>${open.length + cards.length ? `<span class="cnt">${open.length + cards.length}</span>` : ''}
      <span class="seg" style="margin-left:6px">${[['all', 'All', open.length + cards.length], ['questions', 'Questions', questions.length], ['tests', 'Tests', tests.length], ['cards', 'Cards', cards.length], ['notes', 'Notes', notesWaiting().length], ['later', 'Later', later.length]].map(([k, l, n]) => `<button class="${f === k ? 'on' : ''}" data-ifilter="${k}">${l} <span style="opacity:.6">${n}</span></button>`).join('')}</span><span class="sp"></span>
      <span class="seg"><button class="${focus ? 'on' : ''}" data-mode="focus" title="One question at a time, with keyboard shortcuts">One by one</button><button class="${focus ? '' : 'on'}" data-mode="list">All</button></span>
      ${winButtons()}<button class="x" data-close aria-label="Close">✕</button></div>
    <div class="sb">
      ${waiters.map((w) => `<div class="wait"><span class="av">${avatar(w.askedBy || '?', w.project)}</span><div><b>${esc(w.askedBy || 'An agent')} is waiting for your answer</b><small>Answering lets it continue right away${w.until ? ` · waits until ${esc(time(Date.parse(w.until)))}` : ''}</small></div></div>`).join('')}
      ${acc.length >= 2 && f !== 'tests' && f !== 'notes' ? `<div class="bulk"><span>${acc.length} questions have a recommendation</span><span class="sp"></span><button class="btn sm${S.confirmBulk ? ' pri' : ''}" id="acceptAll">${S.confirmBulk ? `Click again to accept all ${acc.length}` : 'Accept all recommendations'}</button></div>` : ''}
      ${focus && flist.length ? `<div class="nav"><button class="btn sm" data-step="-1" aria-label="Previous question">↑</button><button class="btn sm" data-step="1" aria-label="Next question">↓</button><span>${S.focusIdx + 1} of ${flist.length}</span><span class="sp"></span><span class="keys"><span><span class="kbd">J</span> <span class="kbd">K</span> next</span><span><span class="kbd">1–9</span> pick</span><span><span class="kbd">A</span> <span class="kbd">R</span> accept / reject</span><span><span class="kbd">L</span> ${f === 'later' ? 'back' : 'later'}</span></span></div>` : ''}
      ${body || `<div class="empty" style="margin:auto 0">${emptyTxt}</div>`}
      ${sent.length && f !== 'notes' ? `<div class="sub">Answered · waiting for the agent</div><div class="qgrid">${sent.map((q) => qHtml(q)).join('')}</div>` : ''}
      ${history.length && f !== 'notes' ? `<button class="hist-toggle" id="histToggle">${S.showHistory ? '▾' : '▸'} Received by agents (${history.length})</button>${S.showHistory ? `<div class="qgrid">${history.map((q) => qHtml(q)).join('')}</div>` : ''}` : ''}
      ${Object.keys(state.projects).length ? `<button class="lnk alldec" data-decopen="">All decisions</button>` : ''}
      ${sup.length ? `<div class="ws"><span>Waiting without tokens (board_wait), per app:</span>${sup.map(([k, v]) => v.disabled
      ? `<span class="off">✕ ${esc(k)}: off, the app ended waits after about ${esc(v.lastCutAfterSec)} s<button data-wreset="${esc(k)}">Try again</button></span>`
      : v.cuts ? `<span>• ${esc(k)}: ended early once (after about ${esc(v.lastCutAfterSec)} s), once more turns it off</span>`
        : `<span class="ok">✓ ${esc(k)}: works${v.longestSec ? `, longest wait ${esc(Math.round(v.longestSec / 60))} min` : ''}</span>`).join('')}</div>` : ''}
    </div>`;
}

export const focusList = () => { if (S.ifilter === 'later') return laterQuestions(); const open = openQuestions(); const isTest = (q) => q.kind === 'TestPlan' && !pending[q.id]; return S.ifilter === 'tests' ? open.filter(isTest) : S.ifilter === 'questions' ? open.filter((q) => !isTest(q)) : open; };
