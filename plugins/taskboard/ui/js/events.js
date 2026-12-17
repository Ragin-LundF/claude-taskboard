/**
 * Clicks anywhere on the page (one delegated handler).
 */
import { S, $, store, checked, STATUS, state, UI_VERSION } from './core.js';
import { fmtTok } from './helpers.js';
import { sendMsg, openDiff, op, toast, alertError, openDecisions, decProjectDefault, copyText, copyDaySummary, dismissAway, awaySeen } from './messages.js';
import { taskById, openQuestions } from './views.js';
import { closePops, renderCrew, pins, recents, setProject, projRows, projHi, openProjPop, placePop } from './board.js';
import { renderBoard, renderDock } from './traces.js';
import { focusList, acceptableQs } from './questions.js';
import { askRemoveProject } from './usage.js';
import { renderSide, openSide, render, closeSide } from './modal.js';
import { sendAnswer, draftOf } from './answering.js';
import { assignCelebrate } from './celebrate.js';
import { palette } from './palette.js';



/** Wires this part of the page: event handlers, timers. main.js calls it once, in page order. */
export function setup() {
  document.addEventListener('click', (e) => {
    const tgt = e.target;
    if (!tgt.closest('#notifyPop,#bellBtn,#projPop,#projBtn,#crewPop,#crew')) closePops();
    const el = tgt.closest('[data-msgopen],[data-msgsend],[data-specopen],[data-fsince],[data-diff],[data-diffback],[data-pausea],[data-resumea],[data-msga],[data-decopen],[data-deccopy],[data-decwrite],[data-dayopen],[data-daycopy],[data-awayx],[data-awaygo],[data-pbudget],[data-rmproj],[data-rmgo],[data-pin],[data-proj],[data-agent],[data-sel],[data-close],[data-mode],[data-step],[data-editd],[data-pv],[data-save],[data-restore],[data-src],[data-check],[data-edit],[data-del],[data-openq],[data-lane],[data-scope],[data-dtab],[data-setst],[data-round],[data-ifilter],[data-texp],[data-seltests],#addBtn,#inboxBtn,#rings,#moreBtn,#acceptAll,#histToggle,#projBtn,#crew,#dockBtn,#dockAll,#dockArch,#archOpen,.card,.mini,#ver');
    if (!el) return;
    const ds = el.dataset;
    if (ds.msgopen != null) { S.msgOpen = !S.msgOpen; renderSide(); if (S.msgOpen) setTimeout(() => $('#msgIn') && $('#msgIn').focus(), 20); return; }
    if (ds.msgsend != null) { sendMsg(); return; }
    if (ds.specopen != null) { S.specOpen = !S.specOpen; renderSide(); return; }
    if (ds.fsince != null) { S.filesSince = ds.fsince === '1'; renderSide(); return; }
    if (ds.diff) { openDiff(S.sel, ds.diff); return; }
    if (ds.diffback != null) { S.diff = null; renderSide(); return; }
    if (ds.pausea || ds.resumea) { e.stopPropagation(); const [project, agent] = (ds.pausea || ds.resumea).split('|'); op(ds.pausea ? 'pause' : 'resume', { project, agent }).then(() => toast(ds.pausea ? `${agent} pauses after the current step` : `${agent} continues`, 'ok')).catch(alertError); return; }
    if (ds.msga) { e.stopPropagation(); const [project, agent] = ds.msga.split('|'); S.crewMsg = S.crewMsg === ds.msga ? null : ds.msga; renderCrew(); setTimeout(() => $('#crewMsgIn') && $('#crewMsgIn').focus(), 20); return; }
    if (ds.decopen != null) { openDecisions(ds.decopen || decProjectDefault()); return; }
    if (ds.deccopy != null) { copyText(S.decMd || '').then(() => toast('Decisions copied as Markdown', 'ok')); return; }
    if (ds.decwrite != null) {
      const name = S.decAlt ? (($('#decName') || {}).value || '').trim() : undefined;
      op('writeDecisions', { project: S.decProject, name }).then((r) => { S.decAlt = false; renderSide(); toast(`Written to ${r && r.file ? r.file : 'DECISIONS.md'}`, 'ok'); })
        .catch((err) => { if (/already exists/.test(err.message)) { S.decAlt = true; renderSide(); setTimeout(() => $('#decName') && $('#decName').select(), 20); } alertError(err); });
      return;
    }
    if (ds.dayopen != null) { copyDaySummary(); return; }
    if (ds.daycopy != null) { copyDaySummary(); return; }
    if (ds.awayx != null) { dismissAway(); return; }
    if (ds.awaygo) { awaySeen(ds.awaygo); openSide('detail', ds.awaygo); return; }
    if (ds.pbudget) { const v = Math.round((Number(($('#pBudget') || {}).value) || 0) * 1000); op('setProjectBudget', { project: ds.pbudget, budgetDaily: v }).then(() => toast(v ? `Daily budget set to ${fmtTok(v)} tokens` : 'Daily budget removed', 'ok')).catch(alertError); return; }
    if (ds.rmproj) { e.preventDefault(); e.stopPropagation(); askRemoveProject(ds.rmproj); return; }
    if (ds.rmgo) {
      const p = ds.rmgo; const wasCurrent = S.project === p; el.disabled = true;
      op('removeProject', { project: p, confirm: p }).then((r) => {
        toast(`${r.name} removed from the board (${r.tasks} card${r.tasks === 1 ? '' : 's'}, ${r.questions} question${r.questions === 1 ? '' : 's'})`, 'ok');
        S.side = null; S.rmProj = null; store.set('pins', JSON.stringify(pins().filter((x) => x !== p))); store.set('recent', JSON.stringify(recents().filter((x) => x !== p)));
        if (wasCurrent && S.project !== '__all') setProject('__all'); else render();
      }).catch((err) => { el.disabled = false; alertError(err); });
      return;
    }
    if (ds.pin) { e.preventDefault(); e.stopPropagation(); const l = pins(); store.set('pins', JSON.stringify(l.includes(ds.pin) ? l.filter((x) => x !== ds.pin) : [...l, ds.pin])); $('#projList').innerHTML = projRows($('#projQ').value); projHi(); $('#projQ').focus(); return; }
    if (ds.proj != null) { setProject(ds.proj); return; }
    if (ds.agent != null) { S.agent = S.agent === ds.agent ? null : ds.agent; $('#crewPop').classList.remove('open'); render(); return; }
    if (el.id === 'moreBtn') { palette(true); return; }
    if (el.id === 'projBtn') { openProjPop(); return; }
    if (el.id === 'crew') { const p = $('#crewPop'); const o = p.classList.contains('open'); closePops(); if (!o) { p.classList.add('open'); placePop(p, el); } return; }
    if (ds.lane) { S.lane = ds.lane; store.set('lane', ds.lane); renderBoard(); return; }
    if (el.id === 'archOpen') { openSide('archive'); return; }
    if (el.id === 'dockBtn') { S.dock = !S.dock; store.set('dock', S.dock ? '1' : '0'); renderBoard(); return; }
    if (el.id === 'dockAll') { const l = renderDock.list || []; const allOn = l.every((x) => checked.has(x.id)); l.forEach((x) => (allOn ? checked.delete(x.id) : checked.add(x.id))); renderBoard(); return; }
    if (el.id === 'dockArch') {
      let ids = [...checked];
      if (!ids.length) {
        if (!S.confirmArch) { S.confirmArch = true; renderBoard(); setTimeout(() => { if (S.confirmArch) { S.confirmArch = false; renderBoard(); } }, 4000); return; }
        S.confirmArch = false; ids = (renderDock.list || []).map((x) => x.id);
      }
      checked.clear(); if (!ids.length) { renderBoard(); return; }
      op('archive', { ids }).then(() => toast(`${ids.length} card${ids.length > 1 ? 's' : ''} moved to the archive`, 'ok')).catch(alertError); return;
    }
    if (ds.scope) { S[ds.scope] = ds.v === '1'; store.set(ds.scope, ds.v); renderSide(); return; }
    if (ds.dtab) { S.dtab = ds.dtab; renderSide(); return; }
    if (ds.setst) {
      const t = taskById(S.sel); if (!t || t.status === ds.setst) return;
      if (ds.setst === 'done') assignCelebrate(t.id);
      op('update', { id: t.id, status: ds.setst }).then(() => toast(`${t.id} → ${STATUS[ds.setst].label}`, 'ok', 2500)).catch((err) => { assignCelebrate(null); alertError(err); }); return;
    }
    if (ds.round) { S.round[S.sel] = Number(ds.round); renderSide(); return; }
    if (ds.ifilter) { S.ifilter = ds.ifilter; S.focusIdx = 0; store.set('inboxFilter', ds.ifilter); renderSide(); return; }
    if (ds.texp) { S.texp = S.texp === ds.texp ? null : ds.texp; renderSide(); return; }
    if (ds.seltests) { openSide('detail', ds.seltests, 'tests'); return; }
    if (el.id === 'ver') { if (state.serverVersion && state.serverVersion !== UI_VERSION) $('#banner').classList.toggle('show'); return; }
    if (ds.sel) { openSide('detail', ds.sel); return; }
    if (ds.close != null) { closeSide(); return; }
    if (ds.mode) { S.inboxMode = ds.mode; store.set('inboxMode', ds.mode); renderSide(); return; }
    if (ds.step) { const n = focusList().length; if (n) S.focusIdx = (S.focusIdx + Number(ds.step) + n) % n; renderSide(); return; }
    if (ds.editd != null) { S.editing = !S.editing; S.preview = false; S.draft = null; S.confirmDelete = null; renderSide(); if (S.editing) setTimeout(() => $('#dT') && $('#dT').focus(), 20); return; }
    if (ds.pv) { const ta = $('#dD'); if (ta) S.draft = ta.value; S.preview = ds.pv === '1'; renderSide(); return; }
    if (ds.save) {
      const t = taskById(ds.save); if (!t) return;
      const desc = $('#dD') ? $('#dD').value : (S.draft ?? t.description ?? '');
      const status = $('#dS').value;
      const args = { id: t.id, title: $('#dT').value, description: desc,
        spec: $('#dSp').value.trim(), dependsOn: $('#dDep').value.split(/[\s,;]+/).filter(Boolean), budget: Math.round((Number($('#dB').value) || 0) * 1000) };
      if (status !== t.status) args.status = status;
      if (status === 'done' && t.status !== 'done') assignCelebrate(t.id);
      op('update', args).then(() => { S.editing = false; S.draft = null; toast(`${t.id} saved`, 'ok'); render(); }).catch(alertError);
      return;
    }
    if (ds.restore) { op('unarchive', { ids: [ds.restore] }).then(() => toast(`${ds.restore} restored`, 'ok')).catch(alertError); return; }
    if (ds.src) {
      if (el.classList.contains('on')) return;
      if (ds.src !== 'statusline' && !store.get('apiConsent', '')) {
        if (!window.confirm('Use the usage API?\n\nThe board reads your Claude Code login from the macOS Keychain ("Claude Code-credentials"); macOS asks you once to allow it. The token is only sent to Anthropic\'s usage endpoint and never stored. The endpoint is unofficial and may change.')) return;
        store.set('apiConsent', '1');
      }
      op('setLimitsSource', { source: ds.src }).catch(alertError); return;
    }
    if (ds.check) { e.stopPropagation(); S.confirmArch = false; tgt.checked ? checked.add(ds.check) : checked.delete(ds.check); renderBoard(); return; }
    if (ds.edit) { openSide('detail', ds.edit); S.editing = true; renderSide(); setTimeout(() => $('#dT') && $('#dT').focus(), 20); return; }
    if (ds.del) {
      if (S.confirmDelete === ds.del) {
        S.confirmDelete = null;
        op('remove', { id: ds.del }).then(() => { toast(`${ds.del} deleted`, 'ok'); if (S.sel === ds.del) closeSide(); }).catch(alertError);
      } else {
        S.confirmDelete = ds.del; render();
        setTimeout(() => { if (S.confirmDelete === ds.del) { S.confirmDelete = null; render(); } }, 3000);
      }
      return;
    }
    if (ds.openq) { const q = openQuestions().find((x) => x.taskId === ds.openq); openSide('detail', ds.openq, q && q.kind === 'TestPlan' ? 'tests' : 'ov'); if (q) setTimeout(() => { const ta = $('#sideIn').querySelector(`[data-qtext="${CSS.escape(q.id)}"]`); if (ta) ta.scrollIntoView({ block: 'center' }); }, 30); return; }
    if (el.id === 'addBtn') { S.adding = !S.adding; S.focusAdd = S.adding; renderBoard(); return; }
    if (el.id === 'inboxBtn') { S.side === 'inbox' ? closeSide() : openSide('inbox'); return; }
    if (el.id === 'rings') { S.side === 'usage' ? closeSide() : openSide('usage'); return; }
    if (el.id === 'acceptAll') {
      if (!S.confirmBulk) { S.confirmBulk = true; renderSide(); setTimeout(() => { if (S.confirmBulk) { S.confirmBulk = false; renderSide(); } }, 4000); return; }
      S.confirmBulk = false; for (const q of acceptableQs()) sendAnswer(q.id, 'accept', draftOf(q.id)); return;
    }
    if (el.id === 'histToggle') { S.showHistory = !S.showHistory; renderSide(); return; }
    if ((el.classList.contains('card') || el.classList.contains('mini')) && !tgt.closest('button,input')) { openSide('detail', el.dataset.id); }
  });
}
