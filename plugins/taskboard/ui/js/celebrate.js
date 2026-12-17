/**
 * The small celebration when a card is finished (the one playful motion).
 */
import { op, alertError } from './messages.js';
import { taskById } from './views.js';

export function burst(el) {
  if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const r = el.getBoundingClientRect(); const cs = ['#43d39e', '#6ea8ff', '#f2b544', '#ff6b6b', '#c79bff'];
  for (let i = 0; i < 22; i++) {
    const d = document.createElement('i'); d.className = 'confetti';
    d.style.left = r.left + r.width / 2 + 'px'; d.style.top = r.top + 14 + 'px'; d.style.background = cs[i % cs.length];
    d.style.setProperty('--dx', (Math.cos(i) * (60 + i * 4)).toFixed(0) + 'px'); d.style.setProperty('--dy', (-40 - (i % 5) * 18 + i * 3).toFixed(0) + 'px'); d.style.setProperty('--r', i * 47 + 'deg');
    document.body.append(d); setTimeout(() => d.remove(), 950);
  }
}

export let celebrate = null;
export function assignCelebrate(v) { celebrate = v; }

export function moveCard(id, status) {
  const t = taskById(id); if (!t || t.status === status) return Promise.resolve();
  if (status === 'done') celebrate = id;
  return op('update', { id, status }).catch((e) => { celebrate = null; alertError(e); });
}
