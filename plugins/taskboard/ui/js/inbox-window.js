/**
 * The Inbox window (1.20): center, docked left or right, or free.
 */
import { store, S, $ } from './core.js';
import { renderSide } from './modal.js';
import { chatLayout } from './chat-window.js';

export const WIN_MIN_W = 340;

export const WIN_MIN_H = 300;

export const WIN_M = 12;

export let win = (() => { try { return { mode: 'center', dw: 420, ...JSON.parse(store.get('inboxWin', '{}')) }; } catch { return { mode: 'center', dw: 420 }; } })();
export function assignWin(v) { win = v; }

export const narrow = () => matchMedia('(max-width:700px)').matches;

export const winOn = () => S.side === 'inbox' && win.mode !== 'center' && !narrow();

export const saveWin = () => store.set('inboxWin', JSON.stringify(win));

export function winRect() {
  const vw = innerWidth; const vh = innerHeight;
  if (win.mode === 'left' || win.mode === 'right') {
    const w = Math.round(Math.max(Math.min(win.dw || 420, vw - 2 * WIN_M), Math.min(WIN_MIN_W, vw - 2 * WIN_M)));
    return { x: win.mode === 'left' ? WIN_M : vw - w - WIN_M, y: WIN_M, w, h: vh - 2 * WIN_M };
  }
  const w = Math.round(Math.max(Math.min(win.fw || 560, vw - 2 * WIN_M), Math.min(WIN_MIN_W, vw - 2 * WIN_M)));
  const h = Math.round(Math.max(Math.min(win.fh || 620, vh - 2 * WIN_M), Math.min(WIN_MIN_H, vh - 2 * WIN_M)));
  const x = Math.round(Math.min(Math.max(win.fx ?? (vw - w) / 2, WIN_M), vw - w - WIN_M));
  const y = Math.round(Math.min(Math.max(win.fy ?? (vh - h) / 2, WIN_M), vh - h - WIN_M));
  return { x, y, w, h };
}

export function applyWin() {
  const el = $('#side'); const on = winOn() && el.classList.contains('on');
  el.classList.toggle('ibx', S.side === 'inbox' && !narrow()); el.classList.toggle('win', on); el.classList.toggle('wl', on && win.mode === 'left'); el.classList.toggle('wr', on && win.mode === 'right');
  el.setAttribute('aria-modal', on ? 'false' : 'true');
  const app = $('#app'); app.style.paddingLeft = app.style.paddingRight = ''; app.classList.toggle('docked', on && (win.mode === 'left' || win.mode === 'right'));
  if (!on) { el.style.left = el.style.top = el.style.width = el.style.height = ''; try { chatLayout(); } catch {} return; }
  const r = winRect(); Object.assign(el.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
  // docked: the board moves aside instead of hiding under the Inbox
  if (win.mode === 'left') app.style.paddingLeft = `${r.w + 2 * WIN_M}px`;
  if (win.mode === 'right') app.style.paddingRight = `${r.w + 2 * WIN_M}px`;
  $('#scrim').classList.remove('on'); // docked or free: the board stays usable
  try { chatLayout(); } catch {} // 1.23: a docked chat window shares the sides
}

export function setWin(mode) {
  win.mode = mode; saveWin();
  const el = $('#side'); el.classList.add('anim'); setTimeout(() => el.classList.remove('anim'), 200);
  renderSide();
}

export const WIN_ICONS = {
  left: '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><rect x="3.5" y="4.5" width="3.5" height="7" rx=".5" fill="currentColor" stroke="none"/></svg>',
  center: '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><rect x="5" y="5" width="6" height="6" rx=".5" fill="currentColor" stroke="none"/></svg>',
  right: '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><rect x="9" y="4.5" width="3.5" height="7" rx=".5" fill="currentColor" stroke="none"/></svg>',
};

export const winButtons = () => `<span class="winb">${[['left', 'Dock left (the board stays usable)'], ['center', 'Center'], ['right', 'Dock right (the board stays usable)']].map(([m, t]) => `<button class="${win.mode === m ? 'on' : ''}" data-win="${m}" title="${t}" aria-label="${t}">${WIN_ICONS[m]}</button>`).join('')}</span>`;
