/**
 * Chat: rendering the conversation and the composer.
 */
import { esc, $, store } from './core.js';
import { time, avatar } from './helpers.js';
import { md, projName, op, toast, alertError } from './messages.js';
import { CH, mmss, leftSec, presBy, presence, PET_LBL, petList, renderPets } from './pets.js';
import { cwButtons, setCw } from './chat-window.js';
import { openChat, closeChat, watchNow } from './chat-poll.js';

export function chatItemsHtml() {
  const out = []; let tools = [];
  const flush = () => {
    if (!tools.length) return;
    const sum = tools.length === 1 ? `<b>${esc(tools[0].name)}</b> ${esc(tools[0].detail || '')}` : `${tools.length} steps: ${tools.slice(-3).map((t) => `<b>${esc(t.name)}</b> ${esc(t.detail || '')}`).join(' · ')}`;
    out.push(`<details class="tl"><summary>${sum}</summary>${tools.length > 1 ? tools.map((t) => `<div><b>${esc(t.name)}</b> ${esc(t.detail || '')}</div>`).join('') : ''}</details>`);
    tools = [];
  };
  for (const it of CH.items) {
    if (it.k === 'tool') { tools.push(it); continue; }
    flush();
    const tm = it.t ? `<small>${esc(time(Date.parse(it.t)))}</small>` : '';
    if (it.k === 'user') out.push(`<div class="m u">${esc(it.text)}${tm}</div>`);
    else if (it.k === 'agent') out.push(`<div class="m a">${md(it.text)}${tm}</div>`);
    else out.push(`<div class="inf">${esc(it.text)}</div>`);
  }
  flush();
  return out.join('');
}

export function composerHint(p) {
  if (!p) return '<div class="hint">This session has ended. Messages can no longer reach it.</div>';
  if (p.state === 'listening') return `<div class="hint warm">${esc(p.name)} waits for your reply here · ${p.hold ? mmss(leftSec(p.hold.until)) : ''} left · the terminal waits too · <button data-chatrel>Release</button></div>`;
  if (p.state === 'working') return '<div class="hint">It is working. Your message arrives after its next step.</div>';
  if (p.state === 'waiting') return `<div class="hint warm">It waits for ${p.perm || /permission/i.test(p.message || '') ? 'a permission answer' : 'input'}${p.perm && p.permit ? ' (answer above)' : ' in the terminal'}. Your message arrives after its next step.</div>`;
  if (p.state === 'ended') return '<div class="hint">This session has ended. Messages can no longer reach it.</div>';
  return '<div class="hint">It waits at its prompt, where nothing from the board gets in. Type in the terminal to wake it; this message arrives with your next prompt. Tip: keep this window open, and the next time it finishes a turn it waits for your reply here.</div>';
}

export function renderChat(scroll) {
  const host = $('#chatIn'); if (!CH.session) return;
  const p = presBy(CH.session);
  const name = p ? p.name : 'Session'; const proj = p ? p.project : null;
  const opts = presence.filter((x) => x.state !== 'ended' || x.session === CH.session);
  const body = $('#chatBody');
  const keep = body ? { top: body.scrollTop, bottom: body.scrollHeight - body.scrollTop - body.clientHeight < 40 } : null;
  if (keep) CH.atBottom = keep.bottom;
  const ta = $('#chatTa'); const focus = ta && document.activeElement === ta ? { s: ta.selectionStart, e: ta.selectionEnd } : null;
  if (ta) CH.draft = ta.value;
  host.innerHTML = `<div class="ch">${avatar(name, proj)}<span class="nm"><b>${esc(name)}</b><small>${esc(proj ? projName(proj) : '')}${p && p.card ? ` · ${esc(p.card)}` : ''}</small></span>
        <span class="stc ${p ? p.state : ''}">${p ? PET_LBL[p.state] || p.state : 'ended'}</span>
        ${opts.length > 1 ? `<select id="chatSel" aria-label="Session">${opts.map((x) => `<option value="${esc(x.session)}" ${x.session === CH.session ? 'selected' : ''}>${esc(x.name)} · ${esc(projName(x.project))}</option>`).join('')}</select>` : ''}
        ${cwButtons()}<button class="x" data-chatx aria-label="Close chat" title="Close (the agent stops waiting for a reply here)">✕</button></div>
      <div class="cb" id="chatBody">${CH.err ? `<div class="empty">${esc(CH.err)}</div>` : CH.missing ? '<div class="empty">No conversation found for this session yet.</div>' : CH.items.length ? (CH.cut ? '<div class="inf">Earlier messages are not shown</div>' : '') + chatItemsHtml() : `<div class="empty">${CH.next ? 'No messages yet.' : 'Loading…'}</div>`}</div>
      ${CH.newCount && !CH.atBottom ? `<button class="newp" data-chatnew>${CH.newCount} new message${CH.newCount > 1 ? 's' : ''}</button>` : ''}
      <div class="cf">
        ${p && p.perm ? `<div class="perm"><div><b>${esc(name)} asks for permission:</b> ${esc(p.perm.tool ? p.perm.tool.name : p.perm.toolName || 'a tool')}</div>${p.perm.tool && p.perm.tool.detail ? `<code>${esc(p.perm.tool.detail)}</code>` : ''}<div class="acts"><button class="btn sm pri" data-chatperm="1">Allow once</button><button class="btn sm" data-chatperm="0">Deny</button><span class="muted" style="font-size:12px;align-self:center">or answer in the terminal</span></div></div>`
      : p && p.state === 'waiting' && /permission/i.test(p.message || '') ? `<div class="perm"><div><b>${esc(p.message)}</b></div><div class="muted" style="font-size:12px">Answer in the terminal.${CH.permit ? '' : ' Turn on "Answer permission prompts here" to answer the next one from the board.'}</div></div>` : ''}
        ${composerHint(p)}
        <div class="row2"><textarea id="chatTa" rows="1" maxlength="4000" placeholder="${p && p.state !== 'ended' ? `Message to ${esc(name)}` : 'Session ended'}" ${p && p.state !== 'ended' ? '' : 'disabled'} aria-label="Message"></textarea><button class="btn pri" data-chatsend ${p && p.state !== 'ended' ? '' : 'disabled'}>Send</button></div>
        <label class="sw" title="While this window is open, a permission prompt waits up to 60 seconds for Allow once or Deny here, then shows in the terminal as usual."><input type="checkbox" id="chatPermit" ${CH.permit ? 'checked' : ''}> Answer permission prompts here</label>
      </div>`;
  const nb = $('#chatBody'); const nt = $('#chatTa');
  nt.value = CH.draft || ''; autoGrow(nt);
  if (focus) { nt.focus(); try { nt.selectionStart = focus.s; nt.selectionEnd = focus.e; } catch {} }
  if (!keep || (scroll && CH.atBottom) || (keep.bottom && scroll !== false)) { nb.scrollTop = nb.scrollHeight; if (scroll) CH.newCount = 0; } else nb.scrollTop = keep.top;
}

export function autoGrow(t) { t.style.height = 'auto'; t.style.height = Math.min(132, t.scrollHeight + 2) + 'px'; }

export async function chatSend() {
  const t = $('#chatTa'); const text = (t && t.value || '').trim(); const sid = CH.session;
  if (!text || !sid || CH.sending) return;
  CH.sending = true;
  try {
    const r = await op('chatSend', { session: sid, text });
    CH.draft = ''; store.set(`chatDraft.${sid}`, ''); if (t) { t.value = ''; autoGrow(t); }
    toast(r.via === 'reply' ? 'Sent. It continues with your reply.' : r.via === 'next-step' ? 'Sent. It arrives after its next step.' : 'Saved. It arrives with your next prompt in the terminal.', r.via === 'next-prompt' ? 'info' : 'ok');
  } catch (e) { alertError(e); } finally { CH.sending = false; }
}

/** Key C: the session that needs you most, else the last one, else the first. */
export function chatKey() {
  if (CH.session) { const t = $('#chatTa'); if (t) t.focus(); return; }
  const l = petList().filter((p) => p.state !== 'ended');
  const pick = l.find((p) => p.state === 'waiting' || p.state === 'listening') || l.find((p) => p.session === store.get('chatLast', '')) || l[0];
  if (pick) openChat(pick.session); else toast('No agent session is running in this project', 'info');
}

/** Wires this part of the page: event handlers, timers. main.js calls it once, in page order. */
export function setup() {
  $('#chatw').addEventListener('click', (e) => {
    const b = e.target.closest('[data-chatx],[data-chatsend],[data-chatrel],[data-chatperm],[data-cwin],[data-chatnew]');
    if (!b) return;
    if (b.dataset.chatx != null) closeChat();
    else if (b.dataset.chatsend != null) chatSend();
    else if (b.dataset.chatrel != null) op('chatRelease', { session: CH.session }).then(() => toast('Released. The agent stops waiting.', 'info')).catch(alertError);
    else if (b.dataset.chatperm != null) { const p = presBy(CH.session); if (p && p.perm) op('chatPermit', { session: CH.session, id: p.perm.id, allow: b.dataset.chatperm === '1' }).then(() => toast(b.dataset.chatperm === '1' ? 'Allowed once' : 'Denied', 'ok')).catch(alertError); }
    else if (b.dataset.cwin) setCw(b.dataset.cwin);
    else if (b.dataset.chatnew != null) { const nb = $('#chatBody'); nb.scrollTop = nb.scrollHeight; CH.newCount = 0; CH.atBottom = true; renderChat(); }
  });
  $('#chatw').addEventListener('input', (e) => { if (e.target.id === 'chatTa') { CH.draft = e.target.value; store.set(`chatDraft.${CH.session}`, CH.draft); autoGrow(e.target); } });
  $('#chatw').addEventListener('change', (e) => {
    if (e.target.id === 'chatSel') openChat(e.target.value);
    if (e.target.id === 'chatPermit') { CH.permit = e.target.checked; CH.permitSync = true; watchNow(); setTimeout(() => { CH.permitSync = false; }, 3000); }
  });
  $('#chatw').addEventListener('keydown', (e) => {
    if (e.target.id === 'chatTa' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); chatSend(); }
    if (e.key === 'Escape') { e.stopPropagation(); closeChat(); }
  });
  $('#chatw').addEventListener('scroll', (e) => { if (e.target.id === 'chatBody') { const nb = e.target; const atB = nb.scrollHeight - nb.scrollTop - nb.clientHeight < 40; if (atB !== CH.atBottom) { CH.atBottom = atB; if (atB && CH.newCount) { CH.newCount = 0; renderChat(false); } } } }, true);
  $('#pets').addEventListener('click', (e) => {
    const m = e.target.closest('[data-petsmin]'); if (m) { store.set('petsMin', m.dataset.petsmin); renderPets(); return; }
    const p = e.target.closest('[data-chat]'); if (p) { if (CH.session === p.dataset.chat) closeChat(); else openChat(p.dataset.chat); }
  });
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-chatopen]'); if (b && !b.closest('#pets')) { e.stopPropagation(); openChat(b.dataset.chatopen); } }, true);
  setInterval(() => { if (presence.some((p) => p.hold)) { renderPets(); if (CH.session && presBy(CH.session) && presBy(CH.session).hold) { const h = document.querySelector('#chatw .hint.warm'); const p = presBy(CH.session); if (h && p.state === 'listening') h.innerHTML = `${esc(p.name)} waits for your reply here · ${mmss(leftSec(p.hold.until))} left · the terminal waits too · <button data-chatrel>Release</button>`; } } }, 1000);
}
