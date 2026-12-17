/**
 * Data views: filters, projects, cards per column.
 */
import { S, state, num } from './core.js';
import { namesOf, workerOf, shownName } from './helpers.js';
import { isPaused } from './traces.js';

export const inProject = (p) => S.project === '__all' || p === S.project;

export const taskById = (id) => state.tasks.find((t) => t.id === id);

export const qById = (id) => (state.questions || []).find((x) => x.id === id);

export function visibleTasks() {
  const q = S.search.trim().toLowerCase();
  return state.tasks.filter((t) => !t.archived && inProject(t.project) && (!S.agent || namesOf(t).includes(S.agent) || workerOf(t) === S.agent)
    && (!q || [t.id, t.title, t.description, ...namesOf(t).map(shownName), t.note].some((v) => v && String(v).toLowerCase().includes(q))));
}

export function sortFor(status, list) {
  if (status === 'done') return list.sort((a, b) => (b.finishedAt || '').localeCompare(a.finishedAt || ''));
  if (status === 'todo') return list.sort((a, b) => num(a.id) - num(b.id));
  return list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
}

export const kidsOf = (id) => state.tasks.filter((t) => t.parentId === id);

// questions the user parked for later live in the inbox's Later tab and count nowhere else
export const laterQuestions = () => (state.questions || []).filter((q) => q.status === 'open' && !q.hidden && q.later && inProject(q.project)).sort((a, b) => String(b.later).localeCompare(String(a.later)));

export const openQuestions = () => (state.questions || []).filter((q) => q.status === 'open' && !q.hidden && !q.later && inProject(q.project)).sort((a, b) => (b.blocking ? 1 : 0) - (a.blocking ? 1 : 0) || a.createdAt.localeCompare(b.createdAt));

export const tokTotal = (t) => (t.usage ? (t.usage.tokens || 0) + (t.usage.subTokens || 0) : 0);

export const costTotal = (t) => (t.usage ? (t.usage.cost || 0) + (t.usage.subCost || 0) : 0);

export const CREW_ORDER = ['waiting', 'paused', 'working', 'asking', 'reviewing', 'blocked', 'stopped', 'idle'];

/** The crew: agents with a card in progress, in review or blocked, agents waiting for an answer, and agents with open questions. */
export function crewList() {
  const by = {};
  const add = (name) => (by[name] = by[name] || { name, cards: [], waiting: false, asking: 0, tokens: 0 });
  for (const t of state.tasks) {
    const wk = t.archived || !inProject(t.project) ? null : workerOf(t);
    if (!wk) continue;
    if (t.status === 'in_progress' || t.status === 'blocked' || t.status === 'review') add(wk).cards.push(t);
    if (by[wk]) by[wk].tokens += t.usage ? t.usage.tokens || 0 : 0;
  }
  for (const w of state.waiters || []) if (inProject(w.project)) add(w.askedBy || 'An agent').waiting = true;
  for (const q of openQuestions()) if (q.askedBy) add(q.askedBy).asking++;
  return Object.values(by).map((a) => {
    const prog = a.cards.filter((t) => t.status === 'in_progress');
    const alive = prog.filter((t) => t.agentAlive !== false);
    const inRev = a.cards.filter((t) => t.status === 'review');
    const project0 = (alive[0] || prog[0] || inRev[0] || a.cards[0] || {}).project || S.project;
    const st = isPaused(project0, a.name) && !a.waiting ? 'paused' : a.waiting ? 'waiting' : alive.length ? 'working' : prog.length ? 'stopped' : inRev.length ? 'reviewing' : a.cards.length ? 'blocked' : a.asking ? 'asking' : 'idle';
    const cur = alive[0] || prog[0] || inRev[0] || a.cards[0] || null;
    const project = cur ? cur.project : S.project;
    return { ...a, st, cur, project };
  }).sort((x, y) => CREW_ORDER.indexOf(x.st) - CREW_ORDER.indexOf(y.st) || x.name.localeCompare(y.name));
}
