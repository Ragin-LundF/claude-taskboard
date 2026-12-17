/**
 * Live updates from the board server (server-sent events) and the first render.
 */
import { $, assignState, state, assignLoaded, assignUsage, S, dragId } from './core.js';
import { awayTick, toast } from './messages.js';
import { taskById } from './views.js';
import { renderRings } from './limits.js';
import { renderBoard } from './traces.js';
import { render, renderSide } from './modal.js';
import { celebrate, burst, assignCelebrate } from './celebrate.js';
import { questionTransitions, renderBanner, notifyCheck } from './notify.js';
import { onPresence } from './pets.js';

export function setConn(live) { connect.live = live; $('#conn').classList.toggle('live', live); $('#conn').title = live ? 'Live: updates appear instantly' : 'Reconnecting to the board…'; }

export function connect() {
  const es = new EventSource('/api/events');
  es.addEventListener('state', (e) => {
    assignState(JSON.parse(e.data)); state.questions = state.questions || []; state.tasks = state.tasks || []; assignLoaded(true);
    questionTransitions(state.questions); setConn(true); renderBanner(); render(); notifyCheck(); awayTick();
    if (celebrate) { const t = taskById(celebrate); if (t && t.status === 'done') { const el = document.querySelector(`.card[data-id="${CSS.escape(celebrate)}"],.mini[data-id="${CSS.escape(celebrate)}"]`) || $('#dock'); burst(el); toast(`${celebrate} finished`, 'ok', 2500); } assignCelebrate(null); }
  });
  es.addEventListener('usage', (e) => { assignUsage(JSON.parse(e.data)); if (S.side === 'usage') renderSide(); });
  es.addEventListener('presence', (e) => { try { onPresence(JSON.parse(e.data)); } catch (err) { console.error(err); } });
  es.onopen = () => setConn(true);
  es.onerror = () => setConn(false); // EventSource retries on its own; a new leader picks up within ~2 s
  connect.es && connect.es.close(); connect.es = es;
}

/** Wires this part of the page: event handlers, timers. main.js calls it once, in page order. */
export function setup() {
  setInterval(() => { if (!dragId) { renderBoard(); renderRings(); } }, 60000);
  render();
  connect();
}
