'use strict';
/**
 * Spec links and dependencies between cards (1.18).
 */

const { str, resolveId } = require('./core');

/** Spec link relative to the project ("docs/spec.md#heading"); absolute paths inside the project are made relative. */
function cleanSpec(v, project) {
  let s = str(v, 300).trim();
  if (!s) return null;
  if (project && s.startsWith(project.replace(/[\\/]+$/, '') + '/')) s = s.slice(project.replace(/[\\/]+$/, '').length + 1);
  const file = s.split('#')[0];
  if (/^[a-z]+:\/\//i.test(s) || file.startsWith('/') || /^[a-z]:/i.test(file) || file.split(/[\\/]/).includes('..')) throw new Error('spec must be a path inside the project, e.g. docs/spec.md#section');
  return s;
}

function cleanDeps(state, t, list) {
  const ids = [];
  for (const x of Array.isArray(list) ? list : list == null || list === '' ? [] : [list]) {
    if (x == null || x === '') continue;
    const id = resolveId(state, x);
    if (id === t.id) continue;
    if (state.tasks[id].project !== t.project) throw new Error(`${id} belongs to another project`);
    if (!ids.includes(id)) ids.push(id);
  }
  return ids.length ? ids.slice(0, 20) : undefined;
}

function openDeps(state, t) { return (t.dependsOn || []).filter((id) => state.tasks[id] && state.tasks[id].status !== 'done'); }

module.exports = { cleanSpec, cleanDeps, openDeps };
