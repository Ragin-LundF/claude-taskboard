/**
 * Events on the board: search, editing, drag and drop of cards, the project switcher.
 */
import { $, S, assignDragId, dragId, renderPending, assignRenderPending } from './core.js';
import { op, alertError } from './messages.js';
import { assignProjIdx, projRows, projHi, projIdx, setProject } from './board.js';
import { renderBoard } from './traces.js';
import { createFromTemplate } from './templates.js';
import { openSide, renderSide, render } from './modal.js';
import { moveCard } from './celebrate.js';

// drag & drop between columns and onto the finished dock
export const dropZone = (t) => t.closest && t.closest('#board .col,#dock');

/** Wires this part of the page: event handlers, timers. main.js calls it once, in page order. */
export function setup() {
  $('#search').addEventListener('input', (e) => { S.search = e.target.value; renderBoard(); });
  $('#board').addEventListener('dblclick', (e) => {
    const c = e.target.closest && e.target.closest('.card');
    if (c && !e.target.closest('button,input')) { openSide('detail', c.dataset.id); S.editing = true; renderSide(); setTimeout(() => $('#dT') && $('#dT').focus(), 20); }
  });
  $('#board').addEventListener('change', (e) => {
    if (e.target.id === 'addTpl') { S.addTpl = e.target.value === '' ? null : Number(e.target.value); S.tplAgents = null; S.focusAdd = true; renderBoard(); return; }
    if (e.target.dataset.tplag != null && S.tplAgents) S.tplAgents.list[Number(e.target.dataset.tplag)] = e.target.value;
  });
  $('#board').addEventListener('click', (e) => { if (e.target.closest('#tplGo')) createFromTemplate(); });
  $('#board').addEventListener('keydown', (e) => {
    if (e.target.id === 'addIn') {
      if (e.key === 'Escape') { S.adding = false; renderBoard(); return; }
      if (e.key !== 'Enter') return;
      if (S.addTpl != null) { e.preventDefault(); createFromTemplate(); return; }
      const title = e.target.value.trim(); if (!title || S.project === '__all') return;
      e.target.value = '';
      op('add', { project: S.project, title, source: 'ui' }).catch(alertError);
      return;
    }
    if (e.key === 'Enter' && e.target.classList.contains('card')) openSide('detail', e.target.dataset.id);
  });
  document.addEventListener('dragstart', (e) => {
    const card = e.target.closest && e.target.closest('.card,.mini'); if (!card) return;
    assignDragId(card.dataset.id); card.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId);
  });
  document.addEventListener('dragend', () => { assignDragId(null); document.querySelectorAll('.dragging,.drop').forEach((el) => el.classList.remove('dragging', 'drop')); if (renderPending) { assignRenderPending(false); render(); } });
  document.addEventListener('dragover', (e) => {
    if (!dragId) return; const z = dropZone(e.target);
    document.querySelectorAll('.drop').forEach((el) => el !== z && el.classList.remove('drop'));
    if (z) { e.preventDefault(); z.classList.add('drop'); }
  });
  document.addEventListener('drop', (e) => {
    if (!dragId) return; const z = dropZone(e.target); if (!z) return;
    e.preventDefault(); moveCard(dragId, z.id === 'dock' ? 'done' : z.dataset.status);
  });
  window.addEventListener('resize', () => { clearTimeout(window.__rz); window.__rz = setTimeout(() => { if (!dragId) renderBoard(); }, 120); });
  // project switcher
  $('#projQ').addEventListener('input', () => { assignProjIdx(0); $('#projList').innerHTML = projRows($('#projQ').value); projHi(); });
  $('#projQ').addEventListener('keydown', (e) => {
    const rs = [...document.querySelectorAll('#projList .pr')];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { assignProjIdx((projIdx + (e.key === 'ArrowDown' ? 1 : -1) + rs.length) % Math.max(1, rs.length)); projHi(); e.preventDefault(); }
    else if (e.key === 'Enter' && rs[projIdx]) { e.preventDefault(); setProject(rs[projIdx].dataset.proj); }
  });
}
