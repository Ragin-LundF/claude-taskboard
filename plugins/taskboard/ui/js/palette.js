/**
 * Keyboard shortcuts and the command palette.
 */
import { S, store, state, $, STATUS, UI_VERSION, esc, pending, STRUCTURED_KINDS } from './core.js';
import { closeImage } from './attachments.js';
import { openNotes } from './notes.js';
import { winOn } from './inbox-window.js';
import { projName, op, alertError, openDecisions, decProjectDefault, copyDaySummary, away, dismissAway } from './messages.js';
import { openQuestions, taskById, inProject } from './views.js';
import { openProjPop, placePop, setProject, closePops } from './board.js';
import { renderBoard } from './traces.js';
import { focusList, draftFor } from './questions.js';
import { askRemoveProject } from './usage.js';
import { openSide, renderSide, closeSide } from './modal.js';
import { sendAnswer, draftOf } from './answering.js';
import { parkQuestion } from './side-events.js';
import { presence, PET_LBL, CH } from './pets.js';
import { openChat, closeChat } from './chat-poll.js';
import { chatKey } from './chat-render.js';
import { connect } from './live.js';

export let palSel = 0;

export function commands() {
  const cmds = [
    ['Switch project', 'P', () => openProjPop()],
    ['Add a card', 'N', () => { S.adding = true; S.focusAdd = true; S.lane = 'todo'; renderBoard(); }],
    [S.dock ? 'Hide finished cards' : 'Show finished cards', 'D', () => { S.dock = !S.dock; store.set('dock', S.dock ? '1' : '0'); renderBoard(); }],
    ['Open the inbox', 'I', () => openSide('inbox')],
    ['Write a note to the project', 'W', () => openNotes()],
    ['Open agent chat', 'C', () => chatKey()],
    ...presence.filter((p) => p.state !== 'ended').map((p) => [`Chat with ${p.name} (${projName(p.project)}, ${PET_LBL[p.state] || p.state})`, 'chat', () => openChat(p.session)]),
    ['Open usage', 'U', () => openSide('usage')],
    ['Open the archive', '', () => openSide('archive')],
    ['Reports: timeline, insights, release', 'R', () => openSide('reports')],
    ...(state.projects[S.project] ? [
      [`${state.projects[S.project].approvePlans ? 'Stop asking' : 'Ask me'} to approve plans in ${state.projects[S.project].name}`, 'rule', () => op('setProjectOption', { project: S.project, key: 'approvePlans', value: !state.projects[S.project].approvePlans }).catch(alertError)],
      [`Turn the gate before Review ${state.projects[S.project].reviewGate === false ? 'on' : 'off'} in ${state.projects[S.project].name}`, 'rule', () => op('setProjectOption', { project: S.project, key: 'reviewGate', value: state.projects[S.project].reviewGate === false }).catch(alertError)],
    ] : []),
    ['Decisions', 'log', () => openDecisions(decProjectDefault())],
    ['Copy day summary', 'markdown', () => copyDaySummary()],
    ['Notification settings', '', () => { $('#notifyPop').classList.add('open'); placePop($('#notifyPop'), $('#bellBtn'), true); }],
    ['Check agent avatars', '', () => openSide('avatars')],
    ['Show all projects', '', () => setProject('__all')],
    ...(state.projects[S.project] ? [[`Remove ${state.projects[S.project].name} from the board…`, '', () => askRemoveProject(S.project)]] : []),
    ...Object.entries(state.projects).map(([p, v]) => [`Go to ${v.name}`, 'project', () => setProject(p)]),
    ...openQuestions().map((q) => [`${q.id} ${q.question}`, q.kind === 'TestPlan' ? 'test plan' : 'question', () => { if (q.kind === 'TestPlan' && q.taskId && taskById(q.taskId)) { openSide('detail', q.taskId, 'tests'); return; } S.ifilter = 'all'; S.inboxMode = 'focus'; store.set('inboxMode', 'focus'); S.focusIdx = openQuestions().indexOf(q); openSide('inbox'); }]),
    ...state.tasks.filter((t) => !t.archived).map((t) => [`${t.id} ${t.title}`, STATUS[t.status].label.toLowerCase(), () => { if (!inProject(t.project)) setProject(t.project); openSide('detail', t.id); }]),
  ];
  return cmds;
}

export function palette(on) { $('#palBg').classList.toggle('open', on); if (on) { closePops(); $('#palVer').innerHTML = `<span class="conn${connect.live ? ' live' : ''}"></span>Taskboard page v${UI_VERSION} · board server v${esc(state.serverVersion || '?')} · ${connect.live ? 'live' : 'reconnecting'} · data ${esc((state.server || {}).home || '?')}`; $('#palIn').value = ''; palSel = 0; palList(); $('#palIn').focus(); } }

export function palList() {
  const q = $('#palIn').value.toLowerCase().trim();
  const l = commands().filter((c) => !q || c[0].toLowerCase().includes(q)).slice(0, 12);
  palSel = Math.max(0, Math.min(palSel, l.length - 1));
  $('#palList').innerHTML = l.length ? l.map((c, i) => `<li class="${i === palSel ? 'on' : ''}" data-pi="${i}"><span>${esc(c[0])}</span><small>${esc(c[1])}</small></li>`).join('') : '<li><span class="muted">Nothing found</span></li>';
  return l;
}

/** Wires this part of the page: event handlers, timers. main.js calls it once, in page order. */
export function setup() {
  $('#palIn').addEventListener('input', () => { palSel = 0; palList(); });
  $('#palIn').addEventListener('keydown', (e) => {
    const l = palList();
    if (e.key === 'ArrowDown') { palSel = (palSel + 1) % Math.max(1, l.length); palList(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { palSel = (palSel - 1 + l.length) % Math.max(1, l.length); palList(); e.preventDefault(); }
    if (e.key === 'Enter' && l[palSel]) { palette(false); l[palSel][2](); }
  });
  $('#palList').addEventListener('click', (e) => { const li = e.target.closest('li[data-pi]'); if (!li) return; const l = palList(); palette(false); l[Number(li.dataset.pi)][2](); });
  $('#palBg').addEventListener('mousedown', (e) => { if (e.target.id === 'palBg') palette(false); });
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); palette(!$('#palBg').classList.contains('open')); return; }
    if (e.key === 'Escape') {
      if ($('#lbox').classList.contains('open')) closeImage();
      else if ($('#palBg').classList.contains('open')) palette(false);
      else if (document.querySelector('.pop.open')) closePops();
      else if (S.side === 'detail' && S.editing) { S.editing = false; S.draft = null; renderSide(); }
      else if (S.side) closeSide();
      else if (CH.session) closeChat();
      else if (away) dismissAway();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest('input,textarea,select,[contenteditable]') || $('#palBg').classList.contains('open')) return;
    const k = e.key.toLowerCase();
    if (!S.side || winOn()) { // a docked or free Inbox leaves the board usable
      if (k === 'w') { e.preventDefault(); openNotes(); return; }
      if (k === '/') { e.preventDefault(); $('#search').focus(); return; }
      if (k === 'n') { e.preventDefault(); S.adding = true; S.focusAdd = true; S.lane = 'todo'; renderBoard(); return; }
      if (k === 'p') { e.preventDefault(); openProjPop(); return; }
      if (k === 'r' && S.side !== 'inbox') { e.preventDefault(); openSide('reports'); return; }
      if (k === 'd') { S.dock = !S.dock; store.set('dock', S.dock ? '1' : '0'); renderBoard(); return; }
    }
    if (k === 'i') { openSide('inbox'); return; }
    if (k === 'c' && !(S.side === 'inbox' && S.inboxMode === 'focus')) { e.preventDefault(); chatKey(); return; }
    if (k === 'u') { openSide('usage'); return; }
    if (S.side === 'inbox' && S.inboxMode === 'focus') {
      const open = focusList(); const q = open[S.focusIdx]; if (!q) return;
      if (k === 'j' || k === 'arrowdown') { S.focusIdx = (S.focusIdx + 1) % open.length; renderSide(); e.preventDefault(); return; }
      if (k === 'k' || k === 'arrowup') { S.focusIdx = (S.focusIdx - 1 + open.length) % open.length; renderSide(); e.preventDefault(); return; }
      if (pending[q.id]) return;
      if (k === 'l' && q.kind !== 'Info') { parkQuestion(q.id, !q.later); return; }
      if ((k === 'a' || k === 'r') && q.recommendation && !STRUCTURED_KINDS.includes(q.kind) && q.kind !== 'Info') { sendAnswer(q.id, k === 'a' ? 'accept' : 'reject', draftOf(q.id)); return; }
      const n = Number(k);
      if (n >= 1 && n <= 9) {
        if (q.kind === 'MultiChoice') { const o = (q.spec.options || [])[n - 1]; if (o) { const d = draftFor(q); d.selected = d.selected.includes(o.label) ? d.selected.filter((x) => x !== o.label) : [...d.selected, o.label]; renderSide(); } }
        else { const o = (q.options || [])[n - 1]; if (o) sendAnswer(q.id, 'option', draftOf(q.id), typeof o === 'string' ? o : o.label); }
      }
    }
  });
}
