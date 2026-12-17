/**
 * Events in the side panel: answers, attachments by drop or paste, moving the Inbox window.
 */
import { $, pending, qDrafts, qAtt, S, esc, STRUCTURED_KINDS, state, store } from './core.js';
import { money, fmtTok } from './helpers.js';
import { assignAttTarget, dropAtt, viewImage, attTarget, uploadFiles, closeImage } from './attachments.js';
import { sendNote, saveNote } from './notes.js';
import { setWin, narrow, win, assignWin, WIN_MIN_H, WIN_MIN_W, applyWin, winRect, saveWin, winOn } from './inbox-window.js';
import { op, toast, alertError, sendMsg, copyText } from './messages.js';
import { qById } from './views.js';
import { draftFor, focusList } from './questions.js';
import { dayKey, releaseDraft, relCache } from './reports.js';
import { toggleAssign, closeAssign, saveAssign } from './assign.js';
import { usageHtml } from './usage.js';
import { render, renderSide, openSide } from './modal.js';
import { submitStructured, draftOf, sendAnswer, submitPending } from './answering.js';

export function parkQuestion(id, on) {
  op(on ? 'later' : 'unlater', { id }).then(() => toast(on ? `${id} moved to Later` : `${id} moved back to the inbox`, 'ok')).catch(alertError);
}

export const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');

export const clearDrop = (except) => document.querySelectorAll('.dropping').forEach((x) => { if (x !== except) x.classList.remove('dropping'); });

/** Wires this part of the page: event handlers, timers. main.js calls it once, in page order. */
export function setup() {
  // question interactions (inbox and card details share them)
  $('#sideIn').addEventListener('click', (e) => {
    const el = e.target.closest('[data-tpset],[data-tpall],[data-mc],[data-rkup],[data-rkdown],[data-rgrec],[data-qsubmit],[data-qack],[data-qretry],[data-qedit],[data-qdecide],[data-qopt],[data-qsend],[data-qreopen],[data-wreset],[data-qreceived],[data-qdelete],[data-qdismiss],[data-qhide],[data-qlater],[data-qunlater]');
    if (!el) return;
    const ds = el.dataset;
    if (ds.tpset) {
      const d = draftFor(qById(ds.tpset)); const id = ds.id; d.open = d.open || [];
      const was = ds.v === 'p' ? d.passed.includes(id) : d.open.includes(id);
      d.passed = d.passed.filter((x) => x !== id); d.open = d.open.filter((x) => x !== id);
      if (!was) (ds.v === 'p' ? d.passed : d.open).push(id);
      render();
    }
    else if (ds.mc) { const q = qById(ds.mc); const d = draftFor(q); const label = q.spec.options[Number(ds.i)].label; d.selected = d.selected.includes(label) ? d.selected.filter((x) => x !== label) : [...d.selected, label]; renderSide(); }
    else if (ds.rkup || ds.rkdown) { const q = qById(ds.rkup || ds.rkdown); const d = draftFor(q); const i = Number(ds.i); const j = ds.rkup ? i - 1 : i + 1; if (j >= 0 && j < d.order.length) { [d.order[i], d.order[j]] = [d.order[j], d.order[i]]; renderSide(); } }
    else if (ds.rgrec) { const q = qById(ds.rgrec); draftFor(q).value = q.spec.recommended; renderSide(); }
    else if (ds.tpall) { const q = qById(ds.tpall); const d = draftFor(q); const all = []; (q.spec.sections || []).forEach((sec, i) => sec.items.forEach((it, j) => all.push(`${i + 1}.${j + 1}`))); d.passed = d.passed.length === all.length ? [] : all; d.open = []; render(); }
    else if (ds.qsubmit) submitStructured(qById(ds.qsubmit), draftOf(ds.qsubmit));
    else if (ds.qack) sendAnswer(ds.qack, 'acknowledge', '', null, {});
    else if (ds.qretry) submitPending(ds.qretry);
    else if (ds.qedit) { if (pending[ds.qedit] && pending[ds.qedit].draft) qDrafts[ds.qedit] = pending[ds.qedit].draft; if (pending[ds.qedit] && pending[ds.qedit].att) qAtt[ds.qedit] = pending[ds.qedit].att; delete pending[ds.qedit]; render(); }
    else if (ds.qdecide) sendAnswer(ds.q, ds.qdecide, draftOf(ds.q));
    else if (ds.qopt) { const q = qById(ds.qopt); const o = q && q.options[Number(ds.i)]; if (o) sendAnswer(q.id, 'option', draftOf(q.id), typeof o === 'string' ? o : o.label); }
    else if (ds.qsend) sendAnswer(ds.qsend, 'answer', draftOf(ds.qsend));
    else if (ds.qreopen) op('reopen', { id: ds.qreopen }).catch(alertError);
    else if (ds.wreset) op('waitReset', { client: ds.wreset }).then(() => toast(`board_wait turned on again for ${ds.wreset}`, 'ok')).catch(alertError);
    else if (ds.qreceived) op('markDelivered', { id: ds.qreceived }).then(() => toast(`${ds.qreceived} marked as received`, 'ok')).catch(alertError);
    else if (ds.qdelete) {
      if (S.confirmQDelete === ds.qdelete) { S.confirmQDelete = null; op('hideQuestion', { id: ds.qdelete }).then(() => toast(`${ds.qdelete} deleted`, 'ok')).catch(alertError); }
      else { S.confirmQDelete = ds.qdelete; renderSide(); setTimeout(() => { if (S.confirmQDelete === ds.qdelete) { S.confirmQDelete = null; renderSide(); } }, 3000); }
    }
    else if (ds.qdismiss) op('dismiss', { id: ds.qdismiss }).catch(alertError);
    else if (ds.qhide) op('hideQuestion', { id: ds.qhide }).catch(alertError);
    else if (ds.qlater) parkQuestion(ds.qlater, true);
    else if (ds.qunlater) parkQuestion(ds.qunlater, false);
  });
  // 1.20: attachments, notes and the window controls
  $('#sideIn').addEventListener('click', (e) => {
    const el = e.target.closest('[data-attach],[data-attx],[data-attview],[data-notesend],[data-noteedit],[data-notesave],[data-notecancel],[data-noterm],[data-win]');
    if (!el) return;
    const ds = el.dataset;
    if (ds.attach) { assignAttTarget(ds.attach); $('#attIn').value = ''; $('#attIn').click(); }
    else if (ds.attx) dropAtt(ds.attx, Number(ds.i));
    else if (ds.attview) viewImage(ds.attview, ds.name);
    else if (ds.notesend != null) sendNote();
    else if (ds.noteedit) { S.noteEdit = ds.noteedit; S.noteEditText = null; renderSide(); setTimeout(() => { const i = $('#noteEd'); if (i) { i.focus(); i.selectionStart = i.selectionEnd = i.value.length; } }, 20); }
    else if (ds.notesave) saveNote(ds.notesave);
    else if (ds.notecancel != null) { S.noteEdit = null; S.noteEditText = null; renderSide(); }
    else if (ds.noterm) op('hideNote', { id: ds.noterm }).then(() => toast(`${ds.noterm} removed`, 'ok')).catch(alertError);
    else if (ds.win) setWin(ds.win);
  });
  $('#attIn').addEventListener('change', (e) => { if (attTarget && e.target.files.length) uploadFiles(attTarget, e.target.files); assignAttTarget(null); });
  $('#lbox').addEventListener('click', closeImage);
  $('#side').addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    const z = e.target.closest && e.target.closest('[data-drop]');
    e.preventDefault(); e.dataTransfer.dropEffect = z ? 'copy' : 'none';
    clearDrop(z); if (z) z.classList.add('dropping');
  });
  $('#side').addEventListener('dragleave', (e) => { const z = e.target.closest && e.target.closest('[data-drop]'); if (z && !z.contains(e.relatedTarget)) z.classList.remove('dropping'); });
  $('#side').addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); clearDrop(null);
    const z = e.target.closest && e.target.closest('[data-drop]');
    if (z && e.dataTransfer.files.length) uploadFiles(z.dataset.drop, e.dataTransfer.files);
  });
  // a file dropped next to a drop zone must not make the browser leave the board
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener('drop', (e) => { if (hasFiles(e)) { e.preventDefault(); clearDrop(null); } });
  $('#side').addEventListener('paste', (e) => {
    const t = e.target; const key = t.dataset && t.dataset.qtext ? t.dataset.qtext : t.id === 'noteIn' ? 'note' : null;
    const files = e.clipboardData ? [...e.clipboardData.files] : [];
    if (!key || !files.length) return;
    e.preventDefault(); uploadFiles(key, files);
  });
  // move by the header, resize by the edges; docked windows resize their inner edge only
  $('#side').addEventListener('pointerdown', (e) => {
    if (S.side !== 'inbox' || narrow() || e.button !== 0) return;
    const rz = e.target.closest('.rz');
    if (!rz && (!e.target.closest('.sh') || e.target.closest('button,input,select,textarea,a,.seg,.winb'))) return;
    const el = $('#side'); const b = el.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY, r: { x: b.left, y: b.top, w: b.width, h: b.height } };
    const dir = rz ? rz.dataset.rz : null; const docked = win.mode === 'left' || win.mode === 'right';
    let moved = false;
    e.preventDefault();
    const move = (ev) => {
      const dx = ev.clientX - start.x; const dy = ev.clientY - start.y;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
      moved = true; el.classList.add('dragging');
      if (!dir) assignWin({ ...win, mode: 'free', fx: start.r.x + dx, fy: start.r.y + dy, fw: start.r.w, fh: docked ? Math.min(start.r.h, Math.max(WIN_MIN_H, Math.round(innerHeight * 0.7))) : start.r.h });
      else if (docked) win.dw = Math.max(WIN_MIN_W, start.r.w + (win.mode === 'left' ? dx : -dx));
      else {
        let { x, y, w, h } = start.r;
        if (dir.includes('e')) w = start.r.w + dx;
        if (dir.includes('s')) h = start.r.h + dy;
        if (dir.includes('w')) { w = start.r.w - dx; x = start.r.x + dx; }
        if (dir.includes('n')) { h = start.r.h - dy; y = start.r.y + dy; }
        if (w < WIN_MIN_W) { if (dir.includes('w')) x -= WIN_MIN_W - w; w = WIN_MIN_W; }
        if (h < WIN_MIN_H) { if (dir.includes('n')) y -= WIN_MIN_H - h; h = WIN_MIN_H; }
        assignWin({ ...win, mode: 'free', fx: x, fy: y, fw: w, fh: h });
      }
      applyWin();
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      el.classList.remove('dragging');
      if (!moved) return;
      if (win.mode === 'free') { const r = winRect(); Object.assign(win, { fx: r.x, fy: r.y, fw: r.w, fh: r.h }); }
      saveWin(); renderSide();
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  });
  $('#side').addEventListener('dblclick', (e) => { if (S.side === 'inbox' && !narrow() && e.target.closest('.sh') && !e.target.closest('button,input,select,textarea,a,.seg,.winb')) setWin('center'); });
  addEventListener('resize', () => { if (winOn()) applyWin(); });
  $('#sideIn').addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'noteIn') { S.noteDraft = t.value; return; }
    if (t.id === 'noteEd') { S.noteEditText = t.value; return; }
    if (t.id === 'relVer') { S.relVer = t.value; return; }
    if (t.id === 'asgQ') { S.assignQ = t.value; const pos = t.selectionStart; renderSide(); const n = $('#asgQ'); if (n) { n.focus(); n.selectionStart = n.selectionEnd = pos; } return; }
    if (t.id === 'decQ') { S.decQ = t.value; const pos = t.selectionStart; renderSide(); const n = $('#decQ'); if (n) { n.focus(); n.selectionStart = n.selectionEnd = pos; } return; }
    if (t.dataset.qtext) { qDrafts[t.dataset.qtext] = t.value; const b = $('#sideIn').querySelector(`[data-qsendfor="${CSS.escape(t.dataset.qtext)}"]`); if (b) b.disabled = !t.value.trim(); }
    else if (t.dataset.ff) { const d = draftFor(qById(t.dataset.ff)); d.values[t.dataset.name] = t.type === 'checkbox' ? t.checked : t.value; }
    else if (t.dataset.rg) { const q = qById(t.dataset.rg); draftFor(q).value = Number(t.value); const v = $('#sideIn').querySelector(`[data-rgval="${CSS.escape(t.dataset.rg)}"]`); if (v) v.innerHTML = `${esc(t.value)}<small>${esc((q.spec || {}).unit || '')}</small>`; }
    else if (t.dataset.dt) draftFor(qById(t.dataset.dt)).value = t.value;
  });
  $('#sideIn').addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.relsel) { if (t.checked) S.relSel.add(t.dataset.relsel); else S.relSel.delete(t.dataset.relsel); renderSide(); return; }
    if (t.dataset.popt) { op('setProjectOption', { project: S.project, key: t.dataset.popt, value: t.checked }).then(() => toast(`${t.dataset.popt === 'approvePlans' ? 'Approve plans first' : 'Gate before Review'} ${t.checked ? 'on' : 'off'}`, 'ok', 2000)).catch((err) => { t.checked = !t.checked; alertError(err); }); return; }
    if (t.dataset.asg != null && S.assignOpen) { toggleAssign(S.assignOpen, t.dataset.asg, t.checked); return; }
    if (t.id === 'decCard') { S.decCard = t.value; renderSide(); return; }
    if (t.id === 'noteProj') { S.noteProject = t.value; S.noteTo = ''; renderSide(); return; }
    if (t.id === 'noteTo') { S.noteTo = t.value; return; }
    if (t.dataset.fnd && t.dataset.task) { op('toggleFinding', { id: t.dataset.task, finding: t.dataset.fnd, fixed: t.checked, by: 'user' }).catch((err) => { t.checked = !t.checked; alertError(err); }); return; }
    if (t.dataset.ck != null && t.dataset.task) { op('toggleCheck', { id: t.dataset.task, index: Number(t.dataset.ck), done: t.checked }).catch((err) => { t.checked = !t.checked; alertError(err); }); return; }
    if (t.dataset.tp) { const d = draftFor(qById(t.dataset.tp)); const id = t.dataset.id; d.passed = t.checked ? [...new Set([...d.passed, id])] : d.passed.filter((x) => x !== id); renderSide(); return; }
    if (t.dataset.cl) { const q = qById(t.dataset.cl); const d = draftFor(q); const label = q.spec.items[Number(t.dataset.i)].label; d.checked = t.checked ? [...new Set([...d.checked, label])] : d.checked.filter((x) => x !== label); }
    else if (t.dataset.ff) { const d = draftFor(qById(t.dataset.ff)); d.values[t.dataset.name] = t.type === 'checkbox' ? t.checked : t.value; }
  });
  $('#sideIn').addEventListener('keydown', (e) => {
    if (S.assignOpen && e.key === 'Escape' && e.target.closest('.asg')) { e.preventDefault(); e.stopPropagation(); const id = S.assignOpen; closeAssign(); const b = $('#sideIn').querySelector(`[data-asgopen="${CSS.escape(id)}"]`); if (b) b.focus(); return; }
    if (e.target.id === 'asgQ' && e.key === 'Enter') {
      e.preventDefault(); const add = $('#sideIn').querySelector('[data-asgadd]');
      if (add) { toggleAssign(S.assignOpen, add.dataset.asgadd, true); S.assignQ = ''; return; }
      const first = $('#sideIn').querySelector('.asg [data-asg]'); if (first && S.assignQ.trim()) { first.checked = !first.checked; toggleAssign(S.assignOpen, first.dataset.asg, first.checked); S.assignQ = ''; }
      return;
    }
    if (e.target.id === 'msgIn' && e.key === 'Enter') { e.preventDefault(); sendMsg(); return; }
    if (e.target.id === 'noteIn' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); sendNote(); return; }
    if (e.target.id === 'noteEd' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveNote(S.noteEdit); return; }
    if (e.target.dataset.qtext && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault(); const q = qById(e.target.dataset.qtext);
      if (q && STRUCTURED_KINDS.includes(q.kind)) submitStructured(q, e.target.value); else sendAnswer(e.target.dataset.qtext, 'answer', e.target.value);
    }
  });
  $('#sideIn').addEventListener('click', (e) => {
    const r = e.target.closest('[data-rtab],[data-tlday],[data-relall],[data-relmake],[data-relshow],[data-relcopy],[data-relwrite],[data-reldel],[data-planq]');
    if (r) {
      const d = r.dataset;
      if (d.rtab) { S.rtab = d.rtab; renderSide(); return; }
      if (d.tlday != null) { const cur = new Date((S.tlDay || dayKey(new Date())) + 'T12:00'); S.tlDay = d.tlday === '0' ? null : dayKey(new Date(cur.getTime() + Number(d.tlday) * 86400000)); renderSide(); return; }
      if (d.relall != null) { const ids = state.tasks.filter((t) => t.project === S.project && t.status === 'done' && !t.release).map((t) => t.id); const all = ids.every((id) => S.relSel.has(id)); S.relSel = new Set(all ? [] : ids); renderSide(); return; }
      if (d.relmake != null) { const v = ($('#relVer') || {}).value || ''; op('addRelease', { project: S.project, version: v.trim(), ids: [...S.relSel] }).then((x) => { S.relSel = new Set(); S.relVer = ''; S.relOpen = x.id; releaseDraft(x.id).then(() => renderSide()); toast(`Release ${x.version} created`, 'ok', 2500); }).catch(alertError); return; }
      if (d.relshow) { delete relCache[d.relshow]; S.relOpen = S.relOpen === d.relshow ? null : d.relshow; renderSide(); if (S.relOpen) releaseDraft(d.relshow).then(() => renderSide()).catch(alertError); return; }
      if (d.relcopy) { delete relCache[d.relcopy]; releaseDraft(d.relcopy).then((m) => copyText(m.replace(/^<!--.*-->\n/, ''))).then(() => toast('Release draft copied', 'ok', 2000)).catch(alertError); return; }
      if (d.relwrite) { op('writeRelease', { id: d.relwrite }).then((x) => toast(`Written to ${x.file}`, 'ok', 4000)).catch(alertError); return; }
      if (d.reldel) { if (S.relDel !== d.reldel) { S.relDel = d.reldel; renderSide(); return; } S.relDel = null; op('removeRelease', { id: d.reldel }).catch(alertError); return; }
      if (d.planq) { const q = (state.questions || []).find((x) => x.id === d.planq); S.ifilter = 'all'; S.inboxMode = 'focus'; store.set('inboxMode', 'focus'); openSide('inbox'); S.focusIdx = Math.max(0, focusList().indexOf(q)); renderSide(); return; }
    }
    const b = e.target.closest('[data-asgopen],[data-asgadd],[data-asgclear],[data-asgdone]'); if (!b) return;
    const ds = b.dataset;
    if (ds.asgopen != null) { if (S.assignOpen === ds.asgopen) { closeAssign(); return; } S.assignOpen = ds.asgopen; S.assignQ = ''; S.assignNames = null; renderSide(); setTimeout(() => $('#asgQ') && $('#asgQ').focus(), 20); return; }
    if (ds.asgadd != null) { toggleAssign(S.assignOpen, ds.asgadd, true); S.assignQ = ''; setTimeout(() => $('#asgQ') && $('#asgQ').focus(), 20); return; }
    if (ds.asgclear != null) { saveAssign(S.assignOpen, []); return; }
    if (ds.asgdone != null) closeAssign();
  });
  $('#sideIn').addEventListener('mousemove', (e) => {
    const col = e.target.closest && e.target.closest('#days > div'); const tip = $('#tip');
    if (!col || !usageHtml._days) { tip.style.display = 'none'; return; }
    const d = usageHtml._days[Number(col.dataset.i)]; if (!d) return;
    tip.innerHTML = `${esc(new Date(d.day + 'T12:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }))}<br><b>${money(d.cost)}</b> · ${fmtTok(d.tokens)} tokens · ${d.messages} msgs`;
    tip.style.display = 'block';
    tip.style.left = Math.max(8, Math.min(window.innerWidth - tip.offsetWidth - 8, e.clientX - tip.offsetWidth / 2)) + 'px';
    tip.style.top = (e.clientY - tip.offsetHeight - 12) + 'px';
  });
  $('#sideIn').addEventListener('mouseleave', () => { $('#tip').style.display = 'none'; });
}
