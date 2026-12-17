/**
 * Chat: open, poll, heartbeat.
 */
import { store, $ } from './core.js';
import { op } from './messages.js';
import { closePops } from './board.js';
import { CH, renderPets } from './pets.js';
import { chatLayout } from './chat-window.js';
import { renderChat } from './chat-render.js';

export function openChat(session) {
  if (!session) return;
  if (CH.session !== session) {
    if (CH.session) op('chatWatch', { session: CH.session, close: true }).catch(() => {});
    Object.assign(CH, { session, items: [], next: 0, err: null, cut: false, missing: false, newCount: 0, atBottom: true, draft: store.get(`chatDraft.${session}`, ''), permit: false });
    store.set('chatLast', session);
  }
  $('#chatw').classList.add('on');
  closePops();
  chatLayout(); renderChat(); renderPets();
  watchNow(); pollChat();
  setTimeout(() => { const t = $('#chatTa'); if (t) t.focus(); }, 30);
}

export function closeChat() {
  if (!CH.session) return;
  op('chatWatch', { session: CH.session, close: true }).catch(() => {});
  CH.session = null; $('#chatw').classList.remove('on'); $('#chatIn').innerHTML = '';
  chatLayout(); renderPets();
}

export function watchNow() { if (CH.session) op('chatWatch', { session: CH.session, permit: CH.permit }).catch(() => {}); }

export async function pollChat() {
  const sid = CH.session; if (!sid || CH.loading) return;
  CH.loading = true;
  try {
    const r = await fetch(`/api/chat?session=${encodeURIComponent(sid)}&after=${CH.next}`); const j = await r.json();
    if (CH.session !== sid) return;
    if (j.error) { CH.err = j.error; renderChat(); return; }
    CH.err = null; CH.missing = !!j.missing;
    if (j.reset) { CH.items = []; }
    if (!CH.next) CH.cut = !!j.cut;
    if (j.items && j.items.length) {
      CH.items.push(...j.items); if (CH.items.length > 800) CH.items.splice(0, CH.items.length - 800);
      if (CH.next && !CH.atBottom) CH.newCount += j.items.filter((i) => i.k !== 'tool').length;
      CH.next = j.next; renderChat(true);
    } else { const first = !CH.next; CH.next = j.next || CH.next; if (first) renderChat(true); }
  } catch { /* leader changes: the next poll picks it up */ } finally { CH.loading = false; }
}

/** Wires this part of the page: event handlers, timers. main.js calls it once, in page order. */
export function setup() {
  setInterval(() => { if (CH.session) watchNow(); }, 8000);
  addEventListener('pagehide', () => { if (CH.session) { try { fetch('/api/op', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json', 'x-taskboard': '1' }, body: JSON.stringify({ op: 'chatWatch', args: { session: CH.session, close: true } }) }); } catch {} } });
  setInterval(() => { if (CH.session && !document.hidden) pollChat(); }, 1500);
}
