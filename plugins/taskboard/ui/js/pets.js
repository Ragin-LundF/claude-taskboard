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
