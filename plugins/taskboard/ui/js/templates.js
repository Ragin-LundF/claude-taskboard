/**
 * Workflow templates (1.21).
 */
import { state, S, esc, $ } from './core.js';
import { nameK, ME, namesOf } from './helpers.js';
import { toast, op, alertError } from './messages.js';

export const tplList = () => state.templates || [];

/** Names an agent picker offers for a project: its agents, the user's agents, names on its cards. */
export function agentNames(project) {
  const ag = (state.avatars || {}).agents || {}; const seen = new Set(); const out = [];
  const add = (n) => { const k = nameK(n); if (n && n !== ME && k && !seen.has(k)) { seen.add(k); out.push(n); } };
  ((ag.byProject || {})[project] || []).forEach(add); (ag.global || []).forEach(add);
  for (const x of state.tasks) if (x.project === project) { namesOf(x).forEach(add); (x.work || []).forEach((w) => add(w.name)); }
  return out;
}

export function tplAgents(tpl) {
  const names = agentNames(S.project);
  if (!S.tplAgents || S.tplAgents.tpl !== tpl.name) S.tplAgents = { tpl: tpl.name, list: tpl.steps.map((st) => names.find((n) => nameK(n) === nameK(st.agent)) || '') };
  return S.tplAgents.list;
}

export function addRowHtml() {
  const dis = S.project === '__all';
  const tpl = S.addTpl != null ? tplList()[S.addTpl] : null;
  const names = dis ? [] : agentNames(S.project);
  const ag = tpl ? tplAgents(tpl) : [];
  const opts = (cur) => `<option value="">Nobody</option><option value="${ME}"${cur === ME ? ' selected' : ''}>You</option>${names.map((n) => `<option value="${esc(n)}"${n === cur ? ' selected' : ''}>${esc(n)}</option>`).join('')}`;
  return `<div class="add"><div class="addrow"><input id="addIn" placeholder="${dis ? 'Pick a project first (P)' : tpl ? `${tpl.name} title, Enter to create` : 'New card title, Enter to add'}" ${dis ? 'disabled' : ''}>
      <select id="addTpl" title="Template" ${dis ? 'disabled' : ''}><option value="">Single card</option>${tplList().map((x, i) => `<option value="${i}"${S.addTpl === i ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
      ${tpl ? `<div class="tplsteps">${tpl.steps.map((st, i) => `<label><span>${i + 1}. ${esc(st.title)}</span><select data-tplag="${i}" aria-label="Who does ${esc(st.title)}">${opts(ag[i])}</select></label>`).join('')}</div><button class="btn sm pri tplgo" id="tplGo">Create ${tpl.steps.length + 1} cards</button>` : ''}</div>`;
}

export function createFromTemplate() {
  const tpl = S.addTpl != null ? tplList()[S.addTpl] : null; const inp = $('#addIn');
  const title = inp ? inp.value.trim() : '';
  if (!tpl || S.project === '__all') return;
  if (!title) { toast('Give the work a title first', 'err', 3000); if (inp) inp.focus(); return; }
  const ag = tplAgents(tpl);
  op('addTemplate', { project: S.project, title, steps: tpl.steps.map((st, i) => ({ title: st.title, description: st.description || '', agent: ag[i] || '' })) })
    .then((r) => { toast(`${r.created[0].id} ${title}: ${r.created.length - 1} steps created`, 'ok', 3000); if (inp) inp.value = ''; }).catch(alertError);
}
