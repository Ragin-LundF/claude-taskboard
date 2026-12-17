/**
 * Small helpers: dates, durations, text, avatars, API calls, toasts.
 */
import { AVATAR_COLORS, state, esc } from './core.js';
import { taskById } from './views.js';

export function colorFor(name) { let h = 0; for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return AVATAR_COLORS[h % AVATAR_COLORS.length]; }

export function initials(name) { const p = String(name || '?').trim().split(/\s+/); return ((p[0] || '?')[0] + ((p[1] || '')[0] || '')).toUpperCase(); }

export function avatarUrl(name, project) {
  const av = state.avatars || {};
  const k = String(name || '').toLowerCase().replace(/[\s_\-]+/g, '');
  return ((av.byProject || {})[project] || {})[k] || (av.global || {})[k] || null;
}

// 1.21: who a card is assigned to. "user" stands for the person at the board.
export const ME = 'user';

export const shownName = (n) => (n === ME ? 'You' : n);

export const userSet = (t) => t.assignedBy === 'user' && Array.isArray(t.assignees) && t.assignees.length > 0;

export const namesOf = (t) => (userSet(t) ? t.assignees : t.assignee ? [t.assignee] : []);

/** The agent working on the card now (open work session), else the agent it is assigned to. */
export function workerOf(t) { const w = (t.work || [])[(t.work || []).length - 1]; if (w && !w.to && w.name) return w.name; return t.assignee && t.assignee !== ME ? t.assignee : null; }

export const nameK = (n) => String(n || '').toLowerCase().replace(/[\s_\-]+/g, '');

/** 1.21: file conflicts that still matter: both cards in progress. */
export const conflictsOf = (t) => (t.status !== 'in_progress' ? [] : (t.conflicts || []).filter((c) => { const o = taskById(c.with); return o && o.status === 'in_progress'; }));

export function avatarsStack(names, project, max = 3) { return `<span class="avs">${names.slice(0, max).map((n) => `<span class="av" title="${esc(shownName(n))}">${avatar(n, project)}</span>`).join('')}</span>`; }

export function avatar(name, project) {
  if (name === ME) return '<span class="avatar me" title="You"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20.5c.6-4 3.7-6.2 7.5-6.2s6.9 2.2 7.5 6.2"/></svg></span>';
  const url = avatarUrl(name, project);
  // the initials stay underneath: if the image fails to load it removes itself and they show again
  return url ? `<span class="avatar has-img" style="background:${colorFor(name)}">${esc(initials(name))}<img src="${esc(url)}" alt="" onerror="this.parentNode.classList.remove('has-img');this.remove()"></span>`
    : `<span class="avatar" style="background:${colorFor(name)}" title="No avatar for ${esc(name)} (⌘K → Check agent avatars)">${esc(initials(name))}</span>`;
}

export const fmtTok = (n) => (n >= 1e9 ? (n / 1e9).toFixed(1) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1000 ? (n / 1000).toFixed(n >= 1e5 ? 0 : 1) + 'k' : String(Math.round(n || 0)));

export const money = (v) => '$' + (v || 0).toFixed((v || 0) >= 100 ? 0 : 2);

export const hm = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return (m >= 60 ? Math.floor(m / 60) + 'h ' : '') + (m % 60) + 'm'; };

export const time = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export const shortModel = (m) => String(m || '').replace(/^claude-/, '').replace(/-\d{8}$/, '');

export function ago(iso) {
  if (!iso) return '';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  return Math.floor(s / 86400) + 'd ago';
}

export const when = (iso) => { if (!iso) return ''; const d = new Date(iso); const today = d.toDateString() === new Date().toDateString(); return (today ? '' : d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) + ' ') + time(d.getTime()); };
