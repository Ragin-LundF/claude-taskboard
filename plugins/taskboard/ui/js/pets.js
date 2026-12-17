/**
 * Agent pets (1.23): presence from local files, 0 tokens.
 */
import { esc, $, store, S, state, pending } from './core.js';
import { avatar } from './helpers.js';
import { projName } from './messages.js';
import { inProject } from './views.js';
import { renderCrew } from './board.js';
import { notify } from './notify.js';
import { openChat } from './chat-poll.js';
import { renderChat } from './chat-render.js';

export let presence = [];

export let prevPresence = {};

export const CH = { session: null, items: [], next: 0, loading: false, err: null, cut: false, missing: false, newCount: 0, atBottom: true, draft: '', permit: false, sending: false };

export const PET_LBL = { working: 'working', waiting: 'needs you', listening: 'waits for your reply', done: 'finished its turn', stopped: 'stopped', idle: 'idle', ended: 'ended' };

export const PET_ORDER = ['waiting', 'listening', 'done', 'working', 'stopped', 'idle', 'ended'];

export const petList = () => presence.filter((p) => inProject(p.project)).sort((a, b) => PET_ORDER.indexOf(a.state) - PET_ORDER.indexOf(b.state) || a.name.localeCompare(b.name));

export const presBy = (sid) => presence.find((p) => p.session === sid) || null;

export const sessionsOf = (name, project) => presence.filter((p) => p.state !== 'ended' && p.name === name && (!project || p.project === project));

export const toolText = (t) => (t ? `${t.name}${t.detail ? ' ' + t.detail : ''}` : '');

export const leftSec = (iso) => Math.max(0, Math.round((Date.parse(iso) - Date.now()) / 1000));

export const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function petBubble(p) {
  if (p.state === 'waiting') return `<b>${esc(p.name)} needs you</b><br>${esc(p.perm ? toolText(p.perm.tool) : p.message || 'Waiting for permission or input')}`;
  if (p.state === 'listening') return `<b>Your turn</b> · ${esc(p.name)} waits ${p.hold ? mmss(leftSec(p.hold.until)) : ''}`;
  if (p.state === 'done') return `<b>✓ ${esc(p.name)} finished its turn</b>${p.message ? `<br>${esc(p.message)}` : ''}`;
  if (p.state === 'working') return `<b>${esc(p.name)}</b> is working${p.tool ? `<br>${esc(toolText(p.tool))}` : ''}`;
  if (p.state === 'idle') return `<b>${esc(p.name)}</b> is idle · z z`;
  return `<b>${esc(p.name)}</b> · ${PET_LBL[p.state] || p.state}`;
}

export function renderPets() {
  const box = $('#pets'); const list = petList();
  box.hidden = !list.length;
  if (!list.length) return;
  requestAnimationFrame(() => placePets());
  const min = store.get('petsMin', '0') === '1';
  box.classList.toggle('min', min);
  if (min) {
    const w = list.filter((p) => p.state === 'waiting' || p.state === 'listening').length;
    box.innerHTML = `<button class="dot" data-petsmin="0" title="Show agents">${w ? '<i class="w"></i>' : '<i></i>'}${list.length}</button>`;
    return;
  }
  const shown = list.slice(0, 6);
  const speaker = shown.find((p) => p.state === 'waiting' || p.state === 'listening' || p.state === 'done');
  box.innerHTML = `<button class="mini" data-petsmin="1" title="Hide agents" aria-label="Hide agents">›</button>` + shown.map((p) => {
    const say = speaker === p;
    return `<button class="pet ${p.state}${say ? ' say' : ''}${CH.session === p.session ? ' chatting' : ''}" data-chat="${esc(p.session)}" aria-label="${esc(p.name)}: ${PET_LBL[p.state] || p.state}. Open chat">
        <span class="bd">${avatar(p.name, p.project)}<i class="ring"></i></span><i class="sh"></i><span class="tag">!</span><span class="bub">${petBubble(p)}${projName(p.project) && S.project === '__all' ? `<br><small class="muted">${esc(projName(p.project))}</small>` : ''}</span></button>`;
  }).join('') + (list.length > 6 ? `<button class="more" data-chat="${esc(list[6].session)}" title="${esc(list.slice(6).map((p) => `${p.name}: ${PET_LBL[p.state]}`).join('\n'))}">+${list.length - 6}</button>` : '');
}

export function onPresence(list) {
  const before = prevPresence; const now = {};
  for (const p of list) {
    now[p.session] = { state: p.state, at: Date.now() };
    const b = before[p.session];
    if (!b || b.state === p.state) continue;
    if (p.state === 'waiting') notify('waiting', `${p.name} needs you`, p.perm ? `Permission: ${toolText(p.perm.tool)}` : p.message || 'Waiting for permission or input', () => openChat(p.session));
    if (p.state === 'done' && b.state === 'working') notify('stopped', `${p.name} finished its turn`, p.message || projName(p.project), () => openChat(p.session));
  }
  prevPresence = now; presence = list;
  if (CH.session && presBy(CH.session) && CH.permit !== presBy(CH.session).permit && !CH.permitSync) { /* the server forgets the switch after a restart */ CH.permit = presBy(CH.session).permit; }
  renderPets(); renderChat(); renderCrew(); renderTitle();
}

export function renderTitle() {
  const allOpen = (state.questions || []).filter((q) => q.status === 'open' && !q.hidden && !q.later && !pending[q.id]).length;
  const need = presence.filter((p) => p.state === 'waiting').length;
  const n = allOpen + need;
  document.title = (n ? `(${n}) ` : '') + 'Taskboard';
}

// Where the pets sit: dragged by the user (distance from the right and bottom edge, kept in
// localStorage), else bottom right. Docked windows on the right push the default place aside.
let padRight = 0;
const PETS_M = 4;

function petsPos() { try { const p = JSON.parse(store.get('petsPos', 'null')); return p && Number.isFinite(p.r) && Number.isFinite(p.b) ? p : null; } catch { return null; } }

export function placePets(padR) {
  if (padR != null) padRight = padR;
  const box = $('#pets'); const pos = petsPos();
  if (!pos) { box.style.right = `${padRight + 12}px`; box.style.bottom = ''; box.classList.remove('below', 'lefty'); return; }
  const w = box.offsetWidth; const h = box.offsetHeight;
  const r = Math.max(PETS_M, Math.min(pos.r, innerWidth - w - PETS_M));
  const b = Math.max(PETS_M, Math.min(pos.b, innerHeight - h - PETS_M));
  box.style.right = `${r}px`; box.style.bottom = `${b}px`;
  // speech bubbles open away from the edges
  box.classList.toggle('below', innerHeight - b - h < 90);
  box.classList.toggle('lefty', innerWidth - r - w < 230);
}

/** Wires this part of the page: drag the pets anywhere (a click still opens the chat). */
export function setup() {
  const box = $('#pets'); let moved = false;
  box.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const rc = box.getBoundingClientRect();
    const d = { id: e.pointerId, x: e.clientX, y: e.clientY, r: innerWidth - rc.right, b: innerHeight - rc.bottom };
    moved = false;
    const move = (ev) => {
      if (ev.pointerId !== d.id) return;
      const dx = ev.clientX - d.x; const dy = ev.clientY - d.y;
      if (!moved) { if (Math.abs(dx) + Math.abs(dy) < 5) return; moved = true; box.classList.add('drag'); }
      store.set('petsPos', JSON.stringify({ r: Math.round(d.r - dx), b: Math.round(d.b - dy) }));
      placePets();
    };
    const up = (ev) => {
      if (ev.pointerId !== d.id) return;
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      box.classList.remove('drag');
      // keep the place as shown (inside the window), not where the pointer went
      if (moved) { const r2 = box.getBoundingClientRect(); store.set('petsPos', JSON.stringify({ r: Math.round(innerWidth - r2.right), b: Math.round(innerHeight - r2.bottom) })); }
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  });
  // a drag is not a click: swallow the click that ends it
  box.addEventListener('click', (e) => { if (moved) { moved = false; e.stopPropagation(); e.preventDefault(); } }, true);
  // double-click on the free space between pets puts them back in the corner
  box.addEventListener('dblclick', (e) => { if (e.target === box) { store.set('petsPos', 'null'); placePets(); } });
  addEventListener('resize', () => placePets());
}
