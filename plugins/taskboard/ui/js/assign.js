/**
 * Assigning a card to agents or the user (1.21).
 */
import { state, S, esc } from './core.js';
import { ME, nameK, namesOf, avatar, shownName, userSet } from './helpers.js';
import { op, toast, alertError } from './messages.js';
import { taskById } from './views.js';
import { renderSide } from './modal.js';

/** Names the picker offers: the user, this project's agents, the user's agents, names used on the project's cards. */
export function assignGroups(t) {
  const ag = (state.avatars || {}).agents || {};
  const seen = new Set([ME]); const uniq = (list) => list.filter((n) => { const k = nameK(n); if (!k || seen.has(k) || n === ME) return false; seen.add(k); return true; });
  const proj = uniq([...((ag.byProject || {})[t.project] || [])]);
  const mine = uniq([...(ag.global || [])]);
  const used = new Set();
  for (const x of state.tasks) if (x.project === t.project) { for (const n of namesOf(x)) used.add(n); for (const w of x.work || []) if (w.name) used.add(w.name); }
  const board = uniq([...used].sort((a, b) => a.localeCompare(b)));
  return [['', [ME]], ['This project', proj], ['Your agents', mine], ['Used on this board', board]];
}

export function assignPickerHtml(t) {
  const cur = S.assignNames || namesOf(t); const on = new Set(cur.map(nameK));
  const q = (S.assignQ || '').trim(); const ql = q.toLowerCase();
  const hit = (n) => !ql || (n === ME ? ['you', 'me', 'user', 'myself'].some((w) => w.startsWith(ql)) : n.toLowerCase().includes(ql));
  const groups = assignGroups(t).map(([g, list]) => [g, list.filter(hit)]).filter(([, list]) => list.length);
  const all = assignGroups(t).flatMap(([, l]) => l);
  const exact = q && (['you', 'me', 'user', 'myself'].includes(ql) || all.some((n) => nameK(n) === nameK(q)));
  const row = (n) => `<label class="asg-row"><input type="checkbox" data-asg="${esc(n)}" ${on.has(nameK(n)) ? 'checked' : ''}><span class="av">${avatar(n, t.project)}</span><span>${esc(shownName(n))}</span></label>`;
  return `<div class="box asg" role="group" aria-label="Assign ${esc(t.id)}">
      <input id="asgQ" value="${esc(S.assignQ || '')}" maxlength="80" placeholder="Find or type a name" autocomplete="off" data-asgtask="${esc(t.id)}">
      <div class="rows">${groups.map(([g, list]) => `${g ? `<div class="grp">${esc(g)}</div>` : ''}${list.map(row).join('')}`).join('')}${!groups.length && !q ? '<div class="muted">No agents found.</div>' : ''}</div>
      ${q && !exact ? `<button class="btn sm asg-add" data-asgadd="${esc(q)}">Add “${esc(q)}”</button>` : ''}
      <div class="acts">${cur.length && (userSet(t) || S.assignNames) ? '<button class="btn sm" data-asgclear title="Hand the card back to the agents">Clear</button>' : ''}<span class="sp"></span><button class="btn sm pri" data-asgdone>Done</button></div>
    </div>`;
}

/** Saves the user's list right away (an empty list hands the card back to the agents). */
export function saveAssign(id, names) {
  const t = taskById(id); if (!t) return;
  S.assignNames = names.slice();
  op('assign', { id, assignees: names }).then(() => toast(names.length ? `${id} assigned to ${names.map(shownName).join(', ')}` : `${id} is open for the agents again`, 'ok', 2500)).catch((e) => { S.assignNames = null; alertError(e); renderSide(); });
}

export function toggleAssign(id, name, onOff) {
  const t = taskById(id); if (!t) return;
  const cur = (S.assignNames || namesOf(t)).filter((n) => nameK(n) !== nameK(name));
  saveAssign(id, onOff ? [...cur, name] : cur);
}

export function closeAssign() { S.assignOpen = null; S.assignQ = ''; S.assignNames = null; renderSide(); }
