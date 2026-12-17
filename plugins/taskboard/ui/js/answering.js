/**
 * Sending answers.
 */
import { $, pending, qDrafts, qAtt, qInput } from './core.js';
import { attBusy, attReady } from './attachments.js';
import { toast, op } from './messages.js';
import { contextFor } from './questions.js';
import { render } from './modal.js';

export function sendAnswer(id, decision, text, option, context) {
  text = (text || '').trim();
  if (attBusy(id)) { toast('Wait until the files are attached', 'info'); return; }
  const files = decision === 'acknowledge' ? [] : attReady(id);
  if (decision === 'answer' && !text && !files.length) { const ta = $('#sideIn').querySelector(`[data-qtext="${CSS.escape(id)}"]`); if (ta) { ta.focus(); ta.placeholder = 'Type an answer first, or use Accept / Reject'; } return; }
  const label = decision === 'accept' ? 'Accept' + (text ? ` — ${text}` : '') : decision === 'reject' ? 'Reject' + (text ? ` — ${text}` : '') : decision === 'option' ? option + (text ? ` — ${text}` : '')
    : decision === 'submit' ? 'your input' : decision === 'acknowledge' ? 'Got it' : text || 'the attached files';
  const shortLabel = (label.length > 140 ? label.slice(0, 140) + '…' : label) + (files.length ? ` · ${files.length} file${files.length > 1 ? 's' : ''}` : '');
  pending[id] = { label: shortLabel, args: { id, decision, text, option, context, ...(files.length ? { attachments: files } : {}) }, draft: qDrafts[id], att: qAtt[id] };
  delete qDrafts[id]; delete qAtt[id];
  render();
  submitPending(id);
}

export function submitPending(id) {
  const p = pending[id]; if (!p) return;
  p.error = null; render();
  op('answer', p.args).then(() => { delete pending[id]; toast(`Answer to ${id} saved, waiting for the agent to pick it up`, 'info'); render(); })
    .catch((e) => { if (pending[id]) pending[id].error = e.message; toast(`Could not send the answer to ${id}: ${e.message}`, 'err'); render(); });
}

export const draftOf = (id) => { const ta = $('#sideIn').querySelector(`[data-qtext="${CSS.escape(id)}"]`); return ta ? ta.value : (qDrafts[id] || ''); };

export function submitStructured(q, text) {
  try { const ctx = contextFor(q); sendAnswer(q.id, 'submit', text, null, ctx); delete qInput[q.id]; } catch (err) { toast(err.message, 'err'); }
}
