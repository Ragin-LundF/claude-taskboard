'use strict';
/**
 * Operations: mirroring of Claude's own task tools (sent by the PostToolUse hook).
 */

const { who, lockedByUser, agentAssign } = require('../assign');
const { createTask, brief } = require('../cards');
const { registerProject, str, normStatus, findExternal, now } = require('../core');
const { setStatus } = require('../workflow');

const ops = {
  mirrorTodos(state, a) {
    registerProject(state, a.project, a.projectName);
    const prefix = `todo:${a.session}:`;
    const seen = new Set();
    for (const td of a.todos || []) {
      const content = str(td.content, 300).trim();
      if (!content) continue;
      const key = prefix + content;
      seen.add(key);
      const status = normStatus(td.status, 'todo');
      const existing = findExternal(state, key);
      if (existing) {
        setStatus(existing, status, who(a));
        if (status === 'in_progress' && !existing.assignee && !lockedByUser(existing)) existing.assignee = a.assignee || null;
      } else {
        createTask(state, { project: a.project, title: content, status, assignee: status === 'in_progress' ? a.assignee : null, source: 'mirror', externalKey: key, agentPid: a.agentPid, session: a.session });
      }
    }
    // items that disappeared from the todo list and were never finished are dropped
    for (const t of Object.values(state.tasks)) {
      if (t.externalKey && t.externalKey.startsWith(prefix) && !seen.has(t.externalKey) && t.status !== 'done') delete state.tasks[t.id];
    }
    return { ok: true };
  },

  mirrorTaskCreate(state, a) {
    const key = `task:${a.session}:${a.extId || a.subject}`;
    const existing = findExternal(state, key);
    if (existing) return brief(existing);
    return brief(createTask(state, { project: a.project, projectName: a.projectName, title: a.subject, description: a.description, source: 'mirror', externalKey: key, agentPid: a.agentPid, session: a.session }));
  },

  mirrorTaskUpdate(state, a) {
    const key = `task:${a.session}:${a.extId}`;
    const t = findExternal(state, key);
    if (!t) return { ok: false };
    if (a.status === 'deleted') { delete state.tasks[t.id]; return { ok: true }; }
    if (a.subject) t.title = str(a.subject, 300);
    if (a.description) t.description = str(a.description);
    if (a.owner) agentAssign(t, a.owner);
    if (a.status) {
      const s = normStatus(a.status, t.status);
      if (s === 'in_progress' && !t.assignee && !lockedByUser(t)) t.assignee = a.assignee || null;
      setStatus(t, s, who(a));
    }
    t.updatedAt = now();
    return brief(t);
  },
};

module.exports = ops;
