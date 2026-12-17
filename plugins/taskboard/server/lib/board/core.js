'use strict';
/**
 * Basics every board module uses: statuses, ids, text limits, projects.
 */

const STATUSES = ['todo', 'in_progress', 'review', 'blocked', 'done'];

const STATUS_ALIASES = {
  todo: 'todo', pending: 'todo', open: 'todo', backlog: 'todo', 'to do': 'todo',
  in_progress: 'in_progress', 'in-progress': 'in_progress', inprogress: 'in_progress', doing: 'in_progress', wip: 'in_progress', started: 'in_progress',
  review: 'review', in_review: 'review', 'in-review': 'review', 'in review': 'review', reviewing: 'review', 'ready for review': 'review',
  blocked: 'blocked', waiting: 'blocked',
  done: 'done', finished: 'done', completed: 'done', complete: 'done',
};

function emptyState() {
  return { version: 1, nextId: 1, nextQid: 1, rev: 0, projects: {}, tasks: {}, questions: {} };
}

function normStatus(s, fallback = 'todo') {
  if (s == null || s === '') return fallback;
  const v = STATUS_ALIASES[String(s).trim().toLowerCase()];
  if (!v) throw new Error(`Unknown status "${s}". Use one of: ${STATUSES.join(', ')}`);
  return v;
}

function now() { return new Date().toISOString(); }

function str(v, max = 4000) {
  if (v == null) return '';
  return String(v).slice(0, max);
}

function resolveId(state, id) {
  if (id == null) throw new Error('Task id is required');
  let key = String(id).trim().toUpperCase();
  if (/^\d+$/.test(key)) key = `T-${key}`;
  if (!state.tasks[key]) throw new Error(`Task ${id} not found`);
  return key;
}

function registerProject(state, project, projectName) {
  if (!project) throw new Error('project is required');
  if (!state.projects[project]) state.projects[project] = { name: projectName || project.split(/[\\/]/).pop() || project };
  else if (projectName && state.projects[project].name !== projectName) state.projects[project].name = projectName;
}

function childrenOf(state, id) {
  return Object.values(state.tasks).filter((t) => t.parentId === id);
}

function findExternal(state, key) {
  return Object.values(state.tasks).find((t) => t.externalKey === key) || null;
}

function resolveQid(state, id) {
  let key = String(id ?? '').trim().toUpperCase();
  if (/^\d+$/.test(key)) key = `Q-${key}`;
  if (!state.questions[key]) throw new Error(`Question ${id} not found`);
  return key;
}

module.exports = { STATUSES, STATUS_ALIASES, emptyState, normStatus, now, str, resolveId, registerProject, childrenOf, findExternal, resolveQid };
