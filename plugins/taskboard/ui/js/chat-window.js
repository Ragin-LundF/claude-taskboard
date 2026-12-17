/**
 * The chat window's place and size (same behaviour as the Inbox window).
 */
import { store, $ } from './core.js';
import { WIN_M, WIN_MIN_W, WIN_MIN_H, winOn, win, winRect, narrow, WIN_ICONS } from './inbox-window.js';
import { CH } from './pets.js';
import { renderChat } from './chat-render.js';

export let cw = (() => { try { return { mode: 'free', dw: 440, ...JSON.parse(store.get('chatWin', '{}')) }; } catch { return { mode: 'free', dw: 440 }; } })();

export const saveCw = () => store.set('chatWin', JSON.stringify(cw));

export function cwRect(offL = 0, offR = 0) {
  const vw = innerWidth; const vh = innerHeight;
  if (cw.mode === 'left' || cw.mode === 'right') {
    const w = Math.round(Math.max(Math.min(cw.dw || 440, vw - 2 * WIN_M - offL - offR), Math.min(WIN_MIN_W, vw - 2 * WIN_M)));
    return { x: cw.mode === 'left' ? WIN_M + offL : vw - w - WIN_M - offR, y: WIN_M, w, h: vh - 2 * WIN_M };
  }
  const w = Math.round(Math.max(Math.min(cw.fw || 460, vw - 2 * WIN_M), Math.min(WIN_MIN_W, vw - 2 * WIN_M)));
  const h = Math.round(Math.max(Math.min(cw.fh || Math.min(640, vh - 120), vh - 2 * WIN_M), Math.min(WIN_MIN_H, vh - 2 * WIN_M)));
  const cx = cw.mode === 'center' ? (vw - w) / 2 : cw.fx ?? vw - w - 24; const cy = cw.mode === 'center' ? (vh - h) / 2 : cw.fy ?? 72;
  const x = Math.round(Math.min(Math.max(cx, WIN_M), vw - w - WIN_M));
  const y = Math.round(Math.min(Math.max(cy, WIN_M), vh - h - WIN_M));
  return { x, y, w, h };
}

/** Docked windows push the board aside; Inbox and chat can dock on the same side (chat sits next to the Inbox). */
export function chatLayout() {
  const app = $('#app'); const el = $('#chatw');
  const inboxSide = winOn() && $('#side').classList.contains('on') && (win.mode === 'left' || win.mode === 'right') ? win.mode : null;
  const inboxW = inboxSide ? winRect().w + WIN_M : 0;
  const on = !!CH.session && !narrow();
  el.classList.toggle('wl', on && cw.mode === 'left'); el.classList.toggle('wr', on && cw.mode === 'right');
  let padL = inboxSide === 'left' ? inboxW + WIN_M : 0; let padR = inboxSide === 'right' ? inboxW + WIN_M : 0;
  if (on) {
    const r = cwRect(inboxSide === 'left' ? inboxW : 0, inboxSide === 'right' ? inboxW : 0);
    Object.assign(el.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
    if (cw.mode === 'left') padL += r.w + WIN_M + (padL ? 0 : WIN_M);
    if (cw.mode === 'right') padR += r.w + WIN_M + (padR ? 0 : WIN_M);
  } else el.style.left = el.style.top = el.style.width = el.style.height = '';
  app.style.paddingLeft = padL ? padL + 'px' : ''; app.style.paddingRight = padR ? padR + 'px' : '';
  app.classList.toggle('docked', !!(padL || padR));
  $('#pets').style.right = `${padR + 12}px`;
}

export function setCw(mode) { cw.mode = mode; saveCw(); const el = $('#chatw'); el.classList.add('anim'); setTimeout(() => el.classList.remove('anim'), 200); chatLayout(); renderChat(); }

export const cwButtons = () => `<span class="winb">${[['left', 'Dock left (the board stays usable)'], ['center', 'Center'], ['right', 'Dock right (the board stays usable)']].map(([m, t]) => `<button class="${cw.mode === m ? 'on' : ''}" data-cwin="${m}" title="${t}" aria-label="${t}">${WIN_ICONS[m]}</button>`).join('')}</span>`;

/** Wires this part of the page: event handlers, timers. main.js calls it once, in page order. */
export function setup() {
  $('#chatw').addEventListener('pointerdown', (e) => {
    if (narrow() || e.button !== 0) return;
    const rz = e.target.closest('.rz');
    if (!rz && (!e.target.closest('.ch') || e.target.closest('button,input,select,textarea,a,.winb'))) return;
    const el = $('#chatw'); const b = el.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY, r: { x: b.left, y: b.top, w: b.width, h: b.height } };
    const dir = rz ? rz.dataset.rz : null; const docked = cw.mode === 'left' || cw.mode === 'right';
    let moved = false; e.preventDefault();
    const move = (ev) => {
      const dx = ev.clientX - start.x; const dy = ev.clientY - start.y;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
      moved = true;
      if (!dir) cw = { ...cw, mode: 'free', fx: start.r.x + dx, fy: start.r.y + dy, fw: start.r.w, fh: docked ? Math.min(start.r.h, Math.max(WIN_MIN_H, Math.round(innerHeight * 0.7))) : start.r.h };
      else if (docked) cw.dw = Math.max(WIN_MIN_W, start.r.w + (cw.mode === 'left' ? dx : -dx));
      else {
        let { x, y, w, h } = start.r;
        if (dir.includes('e')) w = start.r.w + dx;
        if (dir.includes('s')) h = start.r.h + dy;
        if (dir.includes('w')) { w = start.r.w - dx; x = start.r.x + dx; }
        if (dir.includes('n')) { h = start.r.h - dy; y = start.r.y + dy; }
        if (w < WIN_MIN_W) { if (dir.includes('w')) x -= WIN_MIN_W - w; w = WIN_MIN_W; }
        if (h < WIN_MIN_H) { if (dir.includes('n')) y -= WIN_MIN_H - h; h = WIN_MIN_H; }
        cw = { ...cw, mode: 'free', fx: x, fy: y, fw: w, fh: h };
      }
      chatLayout();
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      if (!moved) return;
      if (cw.mode === 'free') { const r = cwRect(); Object.assign(cw, { fx: r.x, fy: r.y, fw: r.w, fh: r.h }); }
      saveCw(); renderChat();
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  });
  $('#chatw').addEventListener('dblclick', (e) => { if (e.target.closest('.ch') && !e.target.closest('button,input,select,textarea,a,.winb')) setCw('center'); });
  addEventListener('resize', () => { if (CH.session) chatLayout(); });
}
