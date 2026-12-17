/**
 * The side panel as a modal (card, Inbox, usage, archive, avatars) and rendering it all.
 */
import { S, $, dragId, assignRenderPending } from './core.js';
import { applyWin } from './inbox-window.js';
import { decisionsHtml } from './messages.js';
import { taskById } from './views.js';
import { closePops, renderHeader, renderCrew } from './board.js';
import { renderBoard } from './traces.js';
import { inboxHtml } from './questions.js';
import { reportsHtml } from './reports.js';
import { detailHtml } from './detail.js';
import { usageHtml, archiveHtml, avatarsHtml, rmProjectHtml } from './usage.js';

export function renderSide() {
  const on = !!S.side && (S.side !== 'detail' || !!taskById(S.sel));
  if (!on) S.side = null;
  $('#side').classList.toggle('on', on); $('#scrim').classList.toggle('on', on); $('#side').classList.toggle('small', S.side === 'rmproject');
  applyWin();
  if (!on) { $('#sideIn').innerHTML = ''; renderSide.last = null; return; }
  const ae = document.activeElement; const nf = ae && (ae.id === 'noteIn' || ae.id === 'noteEd' || ae.id === 'asgQ') ? { id: ae.id, s: ae.selectionStart, e: ae.selectionEnd } : null;
  const sb = $('#sideIn .sb'); const top = sb ? sb.scrollTop : 0; const prev = renderSide.last;
  const focused = document.activeElement && document.activeElement.dataset && document.activeElement.dataset.qtext;
  const fe = document.activeElement && document.activeElement.dataset && document.activeElement.dataset.ff ? { q: document.activeElement.dataset.ff, name: document.activeElement.dataset.name, pos: document.activeElement.selectionStart } : null;
  $('#sideIn').innerHTML = { inbox: inboxHtml, detail: detailHtml, usage: usageHtml, archive: archiveHtml, avatars: avatarsHtml, rmproject: rmProjectHtml, decisions: decisionsHtml, reports: reportsHtml }[S.side]();
  const key = S.side + ':' + (S.sel || '') + ':' + (S.side === 'detail' ? S.dtab : S.ifilter);
  if (prev === key && $('#sideIn .sb')) $('#sideIn .sb').scrollTop = top;
  renderSide.last = key;
  if (focused) { const ta = $('#sideIn').querySelector(`[data-qtext="${CSS.escape(focused)}"]`); if (ta) { ta.focus(); ta.selectionStart = ta.selectionEnd = ta.value.length; } }
  if (nf) { const el = $('#' + nf.id); if (el) { el.focus(); try { el.selectionStart = nf.s; el.selectionEnd = nf.e; } catch { /* ignore */ } } }
  if (fe) { const el = $('#sideIn').querySelector(`[data-ff="${CSS.escape(fe.q)}"][data-name="${CSS.escape(fe.name)}"]`); if (el) { el.focus(); try { if (fe.pos != null) el.selectionStart = el.selectionEnd = fe.pos; } catch { /* not a text field */ } } }
}

export function openSide(which, sel, tab) {
  closePops();
  if (which === 'detail') { S.diff = null; S.msgOpen = false; S.specOpen = false; S.filesSince = false; S.assignOpen = null; S.assignQ = ''; S.assignNames = null; }
  if (which === 'detail') { S.sel = sel; S.editing = false; S.preview = false; S.draft = null; S.confirmDelete = null; S.dtab = tab || 'ov'; }
  S.side = which;
  render();
}

export const closeSide = () => { S.side = null; S.sel = null; S.editing = false; render(); };

export function render() {
  if (dragId) { assignRenderPending(true); return; }
  renderHeader(); renderCrew(); renderBoard();
  // never wipe a card that is being edited
  if (!(S.side === 'detail' && S.editing && $('#dT'))) renderSide();
}
