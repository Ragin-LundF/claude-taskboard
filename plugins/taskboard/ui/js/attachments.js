/**
 * Attachments on answers and notes (1.20): upload, list, preview.
 */
import { qAtt, esc, $ } from './core.js';
import { noteProject } from './notes.js';
import { toast, op } from './messages.js';
import { qById } from './views.js';
import { renderSide } from './modal.js';

export const ATT_EXT = /\.(png|jpe?g|gif|webp|pdf|txt|md|log|json|csv)$/i;

export const ATT_LIMITS = 'Up to 5 files, 10 MB each: images, PDF, text and logs.';

export const isImg = (f) => /\.(png|jpe?g|gif|webp)$/i.test(f.name || '');

export const kb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

export const fileUrl = (project, f) => `/api/file?project=${encodeURIComponent(project)}&rel=${encodeURIComponent(f.rel || f.path)}`;

export let attSeq = 0;

export let attTarget = null;
export function assignAttTarget(v) { attTarget = v; }

export const attProject = (key) => (key === 'note' ? noteProject() : (qById(key) || {}).project);

export function uploadFiles(key, files) {
  const project = attProject(key);
  if (!project) { toast('Choose a project first', 'err'); return; }
  const list = qAtt[key] = qAtt[key] || [];
  for (const file of [...files]) {
    const name = file.name && !/^image\.\w+$/.test(file.name) ? file.name : `screenshot.${((file.type || '').split('/')[1] || 'png').replace('jpeg', 'jpg')}`;
    if (list.length >= 5) { toast(ATT_LIMITS, 'err'); break; }
    if (!ATT_EXT.test(name)) { toast(`${name}: this file type is not supported. ${ATT_LIMITS}`, 'err'); continue; }
    if (file.size > 10 * 1048576) { toast(`${name} is larger than 10 MB`, 'err'); continue; }
    const item = { id: ++attSeq, name, size: file.size, up: true, project };
    list.push(item);
    fetch(`/api/upload?project=${encodeURIComponent(project)}&name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'x-taskboard': '1', 'content-type': 'application/octet-stream' }, body: file })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status); Object.assign(item, j.result, { up: false }); })
      .catch((e) => { const l = qAtt[key] || []; const i = l.indexOf(item); if (i >= 0) l.splice(i, 1); toast(`Could not attach ${name}: ${e.message}`, 'err'); })
      .finally(() => renderSide());
  }
  renderSide();
}

export function dropAtt(key, id) {
  const l = qAtt[key] || []; const i = l.findIndex((x) => x.id === id); if (i < 0) return;
  const [f] = l.splice(i, 1); renderSide();
  if (f.path) op('dropUpload', { project: f.project, path: f.path }).catch(() => {});
}

export const attReady = (key) => (qAtt[key] || []).filter((f) => !f.up && f.path).map((f) => ({ path: f.path }));

export const attBusy = (key) => (qAtt[key] || []).some((f) => f.up);

export function attChip(project, f, key) {
  const icon = isImg(f) && !f.up && (f.rel || f.path) ? `<img src="${esc(fileUrl(project, f))}" alt="">` : `<span class="fi">${f.up ? '<span class="spin"></span>' : esc(String(f.name || '').split('.').pop().slice(0, 4))}</span>`;
  const inner = `${icon}<span class="nm">${esc(f.name)}</span><small>${esc(kb(f.size || 0))}</small>`;
  if (key) return `<span class="att${f.up ? ' up' : ''}" title="${esc(f.up ? 'Uploading…' : f.name)}">${inner}<button class="x" data-attx="${esc(key)}" data-i="${f.id}" aria-label="Remove ${esc(f.name)}" title="Remove">✕</button></span>`;
  return isImg(f) ? `<button class="att" data-attview="${esc(fileUrl(project, f))}" data-name="${esc(f.name)}" title="${esc(f.path || f.name)}">${inner}</button>`
    : `<a class="att" href="${esc(fileUrl(project, f))}" target="_blank" rel="noopener" title="${esc(f.path || f.name)}">${inner}</a>`;
}

export const attDraftHtml = (key) => { const l = qAtt[key] || []; return l.length ? `<div class="atts">${l.map((f) => attChip(f.project, f, key)).join('')}</div>` : ''; };

export const attViewHtml = (project, list) => (list && list.length ? `<div class="atts">${list.map((f) => attChip(project, f)).join('')}</div>` : '');

export const attBtn = (key) => `<button class="lnk" data-attach="${esc(key)}" title="Attach screenshots or files; drop or paste them here too">Attach</button>`;

export const DROP_NOTE = `<div class="dropnote">Drop to attach · ${ATT_LIMITS}</div>`;

export function viewImage(url, name) { const b = $('#lbox'); b.querySelector('img').src = url; $('#lboxName').textContent = name || ''; b.classList.add('open'); }

export const closeImage = () => { const b = $('#lbox'); b.classList.remove('open'); b.querySelector('img').removeAttribute('src'); };
