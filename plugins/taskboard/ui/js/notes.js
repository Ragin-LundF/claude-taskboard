/**
 * Notes to the project (1.20): an agent takes them at a natural point.
 */
import { state, S, qAtt, esc, $, store } from './core.js';
import { namesOf, ME, workerOf, ago } from './helpers.js';
import { attDraftHtml, DROP_NOTE, attBtn, attViewHtml, attReady, attBusy } from './attachments.js';
import { toast, op, alertError } from './messages.js';
import { inProject, taskById } from './views.js';
import { renderSide, openSide } from './modal.js';

export const noteList = () => (state.notes || []).filter((n) => !n.hidden && inProject(n.project)).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

export const notesWaiting = () => noteList().filter((n) => n.status === 'open');

export const noteProject = () => (state.projects[S.project] ? S.project : state.projects[S.noteProject] ? S.noteProject : (Object.keys(state.projects)[0] || null));

export function projectAgents(p) { const set = new Set(); for (const t of state.tasks) if (t.project === p && !t.archived) { for (const n of namesOf(t)) if (n !== ME) set.add(n); const w = workerOf(t); if (w) set.add(w); } return [...set].sort(); }

export function notesHtml() {
  const p = noteProject(); const multi = !state.projects[S.project]; const agents = p ? projectAgents(p) : [];
  const hasFiles = (qAtt.note || []).length > 0;
  const comp = `<div class="ncomp" data-drop="note"><textarea id="noteIn" maxlength="4000" placeholder="A note or question for the project. An agent picks it up when it finishes its current step.">${esc(S.noteDraft || '')}</textarea>
      ${attDraftHtml('note')}${DROP_NOTE}
      <div class="row">${multi && p ? `<select id="noteProj" aria-label="Project" ${hasFiles ? 'disabled title="Remove the files to choose another project"' : ''}>${Object.entries(state.projects).map(([k, v]) => `<option value="${esc(k)}" ${k === p ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select>` : ''}
        <select id="noteTo" aria-label="Agent"><option value="">Any agent</option>${agents.map((a) => `<option ${S.noteTo === a ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select>
        ${attBtn('note')}<span class="sp"></span><button class="btn sm pri" data-notesend ${p ? '' : 'disabled'} title="⌘/Ctrl+Enter">Send note</button></div></div>`;
  const list = noteList();
  return comp + (list.length ? list.map(noteHtml).join('') : `<div class="empty">No notes yet. A note is for anything that is not a task: a remark, a question to the project, a hint from a test.</div>`);
}

export function noteHtml(n) {
  const got = n.status !== 'open'; const edit = S.noteEdit === n.id && !got;
  const meta = `<div class="meta"><span class="chip">${esc(n.id)}</span>${S.project === '__all' && state.projects[n.project] ? `<span class="chip">${esc(state.projects[n.project].name)}</span>` : ''}${n.to ? `<span>to ${esc(n.to)}</span>` : ''}${n.taskId && taskById(n.taskId) ? `<button class="chip" data-sel="${esc(n.taskId)}">${esc(n.taskId)}</button>` : ''}
      <span class="when"><span class="dot"></span> ${got ? `received by ${esc(n.receivedBy || 'an agent')} · ${esc(ago(n.receivedAt))}` : `waiting for an agent · ${esc(ago(n.createdAt))}`}</span></div>`;
  const body = edit ? `<textarea id="noteEd" maxlength="4000">${esc(S.noteEditText != null ? S.noteEditText : n.text)}</textarea>` : `<p>${esc(n.text)}</p>`;
  const acts = edit ? `<button class="lnk" data-notecancel>Cancel</button><button class="btn sm pri" data-notesave="${esc(n.id)}">Save</button>`
    : `${got ? '' : `<button class="lnk" data-noteedit="${esc(n.id)}">Edit</button>`}<button class="lnk" data-noterm="${esc(n.id)}" title="${got ? 'Remove from the board' : 'Withdraw the note; no agent gets it'}">Remove</button>`;
  return `<div class="note${got ? ' got' : ''}">${meta}${body}${attViewHtml(n.project, n.attachments)}<div class="row"><span class="sp"></span>${acts}</div></div>`;
}

export function sendNote() {
  const p = noteProject(); const text = (S.noteDraft || '').trim(); const files = attReady('note');
  if (!p) return;
  if (attBusy('note')) { toast('Wait until the files are attached', 'info'); return; }
  if (!text && !files.length) { const i = $('#noteIn'); if (i) i.focus(); return; }
  op('addNote', { project: p, text, to: S.noteTo || null, ...(files.length ? { attachments: files } : {}) })
    .then((n) => { S.noteDraft = ''; delete qAtt.note; renderSide(); toast(`${n.id} saved; an agent picks it up when it finishes its current step`, 'ok'); }).catch(alertError);
}

export function saveNote(id) {
  const text = (S.noteEditText != null ? S.noteEditText : '').trim();
  if (!text) { S.noteEdit = null; S.noteEditText = null; renderSide(); return; }
  op('editNote', { id, text }).then(() => { S.noteEdit = null; S.noteEditText = null; renderSide(); toast(`${id} saved`, 'ok'); }).catch(alertError);
}

export function openNotes() { S.ifilter = 'notes'; store.set('inboxFilter', 'notes'); openSide('inbox'); setTimeout(() => { const i = $('#noteIn'); if (i) i.focus(); }, 30); }
