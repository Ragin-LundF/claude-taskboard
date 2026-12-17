'use strict';
/**
 * Operations: notes the user leaves for a project.
 */

const { str, resolveId, now } = require('../core');
const { cleanAttachments } = require('../notes');

const ops = {
  addNote(state, a) {
    if (!state.projects[a.project]) throw new Error('Project not found on the board');
    const files = cleanAttachments(a.attachments);
    const text = str(a.text, 4000).trim();
    if (!text && !files.length) throw new Error('note text is required');
    state.notes = state.notes && typeof state.notes === 'object' ? state.notes : {};
    state.nextNid = state.nextNid || 1;
    const id = `N-${state.nextNid++}`;
    const taskId = a.taskId ? resolveId(state, a.taskId) : null;
    state.notes[id] = { id, project: a.project, text: text || 'See the attached files.', to: str(a.to, 80).trim() || null, taskId, attachments: files, createdAt: now(), status: 'open', receivedBy: null, receivedAt: null, hidden: false };
    return { ...state.notes[id] };
  },

  editNote(state, a) {
    const n = (state.notes || {})[String(a.id || '').toUpperCase()];
    if (!n || n.hidden) throw new Error(`Note ${a.id} not found`);
    if (n.status !== 'open') throw new Error(`${n.id} was already received by ${n.receivedBy || 'an agent'}`);
    const text = str(a.text, 4000).trim();
    if (!text) throw new Error('note text is required');
    n.text = text;
    return { ...n };
  },

  hideNote(state, a) {
    const n = (state.notes || {})[String(a.id || '').toUpperCase()];
    if (!n) throw new Error(`Note ${a.id} not found`);
    if (n.hidden) return { __noChange: true };
    n.hidden = true;
    return { id: n.id, hidden: true };
  },
};

module.exports = ops;
