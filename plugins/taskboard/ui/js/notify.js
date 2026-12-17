/**
 * Browser notifications (browser only, no tokens).
 */
import { store, $, state, prevQuestions, assignPrevQuestions, UI_VERSION, esc } from './core.js';
import { conflictsOf, workerOf } from './helpers.js';
import { toast } from './messages.js';
import { closePops, placePop } from './board.js';
import { openSide } from './modal.js';

export const NF_DEFAULT = { question: true, waiting: true, review: true, blocked: true, stopped: false, sound: false };

export const nf = (() => { try { return { ...NF_DEFAULT, ...JSON.parse(store.get('notify', '{}')) }; } catch { return { ...NF_DEFAULT }; } })();

export let nfOn = store.get('notifyOn', '0') === '1';

export let seen = null;

export const permission = () => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);

export function renderNotifyBtn() {
  const on = nfOn && permission() === 'granted';
  const b = $('#bellBtn'); b.classList.toggle('on', on); b.title = on ? 'Notifications on' : 'Notifications off';
  document.querySelectorAll('[data-nf]').forEach((c) => { c.checked = !!nf[c.dataset.nf]; });
  $('#notifyHint').textContent = permission() === 'denied' ? 'The browser blocks notifications for this page. Allow them in the site settings (lock icon in the address bar).'
    : permission() === 'unsupported' ? 'This browser has no notifications; the sound and the tab title still work.' : 'Works while the board is open in a browser tab, also in the background. Uses no tokens.';
  $('#notifyOff').style.display = nfOn ? '' : 'none';
}

export let audio = null;

export function beep() {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(); const g = audio.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(880, audio.currentTime); o.frequency.setValueAtTime(1320, audio.currentTime + 0.09);
    g.gain.setValueAtTime(0.0001, audio.currentTime); g.gain.exponentialRampToValueAtTime(0.15, audio.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.3);
    o.connect(g); g.connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.32);
  } catch { /* no audio */ }
}

export function notify(kind, title, body, onClick) {
  if (!nfOn || !nf[kind]) return;
  if (nf.sound) beep();
  if (permission() !== 'granted') return;
  try { const n = new Notification(title, { body, tag: `taskboard-${kind}-${title}`, silent: true }); n.onclick = () => { window.focus(); n.close(); if (onClick) onClick(); }; } catch { /* ignore */ }
}

export function notifyCheck() {
  const qs = (state.questions || []).filter((q) => q.status === 'open' && !q.hidden);
  const waiters = state.waiters || [];
  const blocked = state.tasks.filter((t) => t.status === 'blocked' && !t.archived);
  const stopped = state.tasks.filter((t) => t.status === 'in_progress' && t.agentAlive === false && !t.archived);
  const inReview = state.tasks.filter((t) => t.status === 'review' && !t.archived);
  const confl = state.tasks.filter((t) => !t.archived && conflictsOf(t).length);
  const now = { q: new Set(qs.map((q) => q.id)), w: new Set(waiters.map((w) => w.id)), b: new Set(blocked.map((t) => t.id)), s: new Set(stopped.map((t) => t.id)), r: new Set(inReview.map((t) => t.id)), c: new Set(confl.map((t) => t.id)) };
  if (seen) {
    const newQ = qs.filter((q) => !seen.q.has(q.id));
    if (newQ.length) notify('question', newQ.length === 1 ? `${newQ[0].askedBy || 'An agent'} asks` : `${newQ.length} new questions`, newQ.length === 1 ? newQ[0].question : newQ.map((q) => '• ' + q.question).join('\n').slice(0, 300), () => openSide('inbox'));
    for (const w of waiters.filter((x) => !seen.w.has(x.id))) notify('waiting', `${w.askedBy || 'An agent'} is waiting for your answer`, 'Answering lets it continue right away.', () => openSide('inbox'));
    for (const t of inReview.filter((x) => !seen.r.has(x.id))) notify('review', `${t.id} ready for review`, t.title + (t.note ? ` — ${t.note}` : ''), () => openSide('detail', t.id));
    for (const t of blocked.filter((x) => !seen.b.has(x.id))) notify('blocked', `${t.id} blocked`, t.title + (t.note ? ` — ${t.note}` : ''), () => openSide('detail', t.id));
    for (const t of confl.filter((x) => !(seen.c || new Set()).has(x.id))) { const c = conflictsOf(t)[0]; notify('blocked', `File conflict on ${t.id}`, `${c.path} is also changed on ${c.with}${c.by ? ' by ' + c.by : ''}`, () => openSide('detail', t.id)); }
    for (const t of stopped.filter((x) => !seen.s.has(x.id))) notify('stopped', `${workerOf(t) || 'The agent'} stopped`, `${t.id} ${t.title} is still in progress`, () => openSide('detail', t.id));
  }
  seen = now;
}

/** Toasts for question changes made elsewhere (an agent picked an answer up, a new question arrived). */
export function questionTransitions(next) {
  if (prevQuestions) {
    for (const q of next) {
      const before = prevQuestions[q.id];
      if (!before && q.status === 'open') toast(`New question ${q.id}${q.askedBy ? ` from ${q.askedBy}` : ''}: ${q.question.slice(0, 90)}`, 'info', 6000);
      else if (before && !before.delivered && q.delivered && q.status !== 'open') toast(`✓ ${q.id}${q.externalId ? ` [${q.externalId}]` : ''} received by ${q.askedBy || 'the agent'}`, 'ok', 6000);
    }
  }
  assignPrevQuestions(Object.fromEntries(next.map((q) => [q.id, { delivered: q.delivered, status: q.status }])));
}

export function renderBanner() {
  const sv = state.serverVersion; const v = $('#ver');
  v.textContent = `v${sv || UI_VERSION}`;
  v.classList.toggle('mismatch', !!sv && sv !== UI_VERSION);
  v.title = sv === UI_VERSION ? `Taskboard v${sv}` : `Board server v${sv || '?'} · page v${UI_VERSION}`;
  const b = $('#banner');
  if (!sv || sv === UI_VERSION) { b.classList.remove('show'); return; }
  b.innerHTML = `<b>Version mismatch:</b> the board server runs v${esc(sv)}, this page is v${UI_VERSION}. Answers and buttons may not work. Restart your Claude sessions (or quit the oldest one); newer sessions take the board over automatically.`;
  b.classList.add('show');
}

/** Wires this part of the page: event handlers, timers. main.js calls it once, in page order. */
export function setup() {
  $('#bellBtn').addEventListener('click', async () => {
    const pop = $('#notifyPop');
    if (!nfOn) { if (permission() === 'default') { try { await Notification.requestPermission(); } catch { /* ignore */ } } nfOn = true; store.set('notifyOn', '1'); }
    const was = pop.classList.contains('open'); closePops(); if (!was) { pop.classList.add('open'); placePop(pop, $('#bellBtn'), true); } renderNotifyBtn();
  });
  $('#notifyOff').addEventListener('click', () => { nfOn = false; store.set('notifyOn', '0'); $('#notifyPop').classList.remove('open'); renderNotifyBtn(); toast('Notifications off', 'info'); });
  $('#notifyPop').addEventListener('change', (e) => { const k = e.target.dataset.nf; if (k) { nf[k] = e.target.checked; store.set('notify', JSON.stringify(nf)); if (k === 'sound' && nf.sound) beep(); } });
  renderNotifyBtn();
}
