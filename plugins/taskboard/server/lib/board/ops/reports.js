'use strict';
/**
 * Operations: workflow templates, releases and the decision log.
 */

const { setAssignees } = require('../assign');
const { createTask, brief } = require('../cards');
const { str, resolveId, now } = require('../core');
const { releaseMarkdown, decisionsMarkdown } = require('../markdown');

const ops = {
  /** 1.21: the user creates cards from a workflow template (parent + steps, each assigned and waiting for the one before). */
  addTemplate(state, a) {
    const title = str(a.title, 300).trim();
    if (!title) throw new Error('title is required');
    const steps = (Array.isArray(a.steps) ? a.steps : []).filter((x) => x && str(x.title, 200).trim()).slice(0, 12);
    if (!steps.length) throw new Error('the template has no steps');
    const parent = createTask(state, { project: a.project, projectName: a.projectName, title, description: str(a.description), source: 'ui' });
    const out = [brief(parent)]; let prev = null;
    for (const st of steps) {
      const t = createTask(state, { project: a.project, title: `${str(st.title, 200).trim()}: ${title}`.slice(0, 300), description: str(st.description), parentId: parent.id, source: 'ui', dependsOn: prev ? [prev] : undefined });
      if (st.agent && str(st.agent, 80).trim()) setAssignees(t, [st.agent]);
      out.push(brief(t)); prev = t.id;
    }
    return { created: out };
  },

  /** 1.21: a release groups finished cards under a version (drafts of changelog and test plan are built in the UI). */
  addRelease(state, a) {
    const version = str(a.version, 40).trim();
    if (!version) throw new Error('version is required');
    if (!state.projects[a.project]) throw new Error('Project not found on the board');
    state.releases = Array.isArray(state.releases) ? state.releases : [];
    if (state.releases.some((r) => r.project === a.project && r.version === version)) throw new Error(`Release ${version} already exists`);
    const ids = (a.ids || []).map((i) => resolveId(state, i)).filter((id) => state.tasks[id].project === a.project && state.tasks[id].status === 'done');
    if (!ids.length) throw new Error('pick at least one finished card');
    for (const id of ids) state.tasks[id].release = version;
    const r = { id: `R-${state.releases.length + 1}-${Date.now().toString(36)}`, project: a.project, version, cards: ids, at: now() };
    state.releases.push(r);
    return r;
  },

  removeRelease(state, a) {
    const r = (state.releases || []).find((x) => x.id === a.id);
    if (!r) throw new Error('Release not found');
    for (const id of r.cards) if (state.tasks[id] && state.tasks[id].release === r.version) delete state.tasks[id].release;
    state.releases = state.releases.filter((x) => x !== r);
    return { removed: r.id };
  },

  /** Read-only: the project's decision log as Markdown. */
  releaseDraft(state, a) {
    const r = (state.releases || []).find((x) => x.id === a.id);
    if (!r) throw new Error('Release not found');
    return { markdown: releaseMarkdown(state, r), version: r.version, project: r.project };
  },

  decisions(state, a) {
    if (!state.projects[a.project]) throw new Error('Project not found on the board');
    return { markdown: decisionsMarkdown(state, a.project) };
  },
};

module.exports = ops;
