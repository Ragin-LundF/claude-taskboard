'use strict';
/**
 * Notes the user leaves for a project, and attachment lines in answers and notes.
 */

const { str } = require('./core');
const { reachesCaller } = require('./messages');

/** Attachments the server checked (node.js): absolute path, path in the project, name, size, type. At most 5. */
function cleanAttachments(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 5).filter((f) => f && typeof f.path === 'string' && f.path).map((f) => ({
    path: str(f.path, 1000), rel: str(f.rel, 600) || null, name: str(f.name, 120) || 'file', size: Number(f.size) || 0, type: str(f.type, 80) || null,
  }));
}

const attachLine = (files) => (files && files.length ? `Attached files (open them with Read): ${files.map((f) => f.path).join(', ')}` : '');

function withFiles(text, files) { const l = attachLine(files); return l ? `${text}${text ? '\n' : ''}${l}` : text; }

function noteText(n) {
  return `The user left a note for this project on the taskboard (${n.id}${n.taskId ? `, about ${n.taskId}` : ''}): "${n.text}"\n`
    + (n.attachments && n.attachments.length ? `${attachLine(n.attachments)}\n` : '')
    + 'This is not a task card. Act on it when it fits: answer in your reply, change the work, or add a card with board_add if it is real work.';
}

/** Open notes the calling session may take (same matching as messages). */
function notesFor(state, a) {
  return Object.values(state.notes || {}).filter((n) => n.status === 'open' && !n.hidden && reachesCaller(state, n, a));
}

module.exports = { cleanAttachments, attachLine, withFiles, noteText, notesFor };
