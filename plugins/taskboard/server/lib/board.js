'use strict';
/**
 * Board state and all mutating operations. Only the leader process applies
 * operations; followers, hooks and the web UI send them to the leader via HTTP.
 */

const STATUSES = ['todo', 'in_progress', 'review', 'blocked', 'done'];
const a2ui = require('./a2ui');
const { worktreeMain } = require('./config');
const STATUS_ALIASES = {
  todo: 'todo', pending: 'todo', open: 'todo', backlog: 'todo', 'to do': 'todo',
  in_progress: 'in_progress', 'in-progress': 'in_progress', inprogress: 'in_progress', doing: 'in_progress', wip: 'in_progress', started: 'in_progress',
  review: 'review', in_review: 'review', 'in-review': 'review', 'in review': 'review', reviewing: 'review', 'ready for review': 'review',
  blocked: 'blocked', waiting: 'blocked',
  done: 'done', finished: 'done', completed: 'done', complete: 'done',
};

function emptyState() {
  return { version: 1, nextId: 1, nextQid: 1, rev: 0, projects: {}, tasks: {}, questions: {} };
}

function normStatus(s, fallback = 'todo') {
  if (s == null || s === '') return fallback;
  const v = STATUS_ALIASES[String(s).trim().toLowerCase()];
  if (!v) throw new Error(`Unknown status "${s}". Use one of: ${STATUSES.join(', ')}`);
  return v;
}

function now() { return new Date().toISOString(); }

function str(v, max = 4000) {
  if (v == null) return '';
  return String(v).slice(0, max);
}

function resolveId(state, id) {
  if (id == null) throw new Error('Task id is required');
  let key = String(id).trim().toUpperCase();
  if (/^\d+$/.test(key)) key = `T-${key}`;
  if (!state.tasks[key]) throw new Error(`Task ${id} not found`);
  return key;
}

function registerProject(state, project, projectName) {
  if (!project) throw new Error('project is required');
  if (!state.projects[project]) state.projects[project] = { name: projectName || project.split(/[\\/]/).pop() || project };
  else if (projectName && state.projects[project].name !== projectName) state.projects[project].name = projectName;
}

function createTask(state, a) {
  registerProject(state, a.project, a.projectName);
  const title = str(a.title, 300).trim();
  if (!title) throw new Error('title is required');
  let parentId = null;
  if (a.parentId) parentId = resolveId(state, a.parentId);
  const id = `T-${state.nextId++}`;
  const status = normStatus(a.status);
  const t = {
    id,
    project: parentId ? state.tasks[parentId].project : a.project,
    title,
    description: str(a.description),
    status,
    assignee: str(a.assignee, 80).trim() || null,
    parentId,
    note: str(a.note, 1000) || null,
    source: a.source || 'agent',
    externalKey: a.externalKey || null,
    archived: false,
    createdAt: now(),
    updatedAt: now(),
    finishedAt: status === 'done' ? now() : null,
  };
  state.tasks[id] = t;
  t.statusSince = t.createdAt;
  if (a.spec) t.spec = cleanSpec(a.spec, t.project);
  if (a.dependsOn) { const d = cleanDeps(state, t, a.dependsOn); if (d) t.dependsOn = d; }
  if (a.agentPid || a.session) trackWork(t, who(a));
  return t;
}

// ---- Markdown checklists in descriptions ("- [ ] item"), numbered from 1 in order
const CHECK_RE = /^(\s*[-*+]\s+\[)( |x|X)(\]\s+)(.*)$/;
function checklistItems(desc) {
  const out = [];
  String(desc || '').split('\n').forEach((line, i) => { const m = CHECK_RE.exec(line); if (m) out.push({ line: i, done: m[2] !== ' ', text: m[4].trim() }); });
  return out;
}
/** Which items a list of numbers (1-based) or texts (case-insensitive substring) points at. */
function matchItems(items, refs) {
  const hit = new Set();
  for (const r of Array.isArray(refs) ? refs : refs == null ? [] : [refs]) {
    const n = Number(r);
    if (Number.isInteger(n) && n >= 1 && n <= items.length && String(r).trim() === String(n)) { hit.add(n - 1); continue; }
    const t = String(r).toLowerCase().trim();
    if (!t) continue;
    const i = items.findIndex((it) => it.text.toLowerCase() === t);
    const j = i >= 0 ? i : items.findIndex((it) => it.text.toLowerCase().includes(t));
    if (j >= 0) hit.add(j);
  }
  return hit;
}
/** Returns the description with the given item indexes set to done / not done. */
function setChecks(desc, idx, done) {
  const lines = String(desc || '').split('\n');
  const items = checklistItems(desc);
  for (const k of idx) { const it = items[k]; if (!it) continue; lines[it.line] = lines[it.line].replace(CHECK_RE, (m0, a1, a2, a3, a4) => `${a1}${done ? 'x' : ' '}${a3}${a4}`); }
  return lines.join('\n');
}
/** On finish, every checklist item counts as done except the ones the agent names as not met. */
function tickOnFinish(t, unchecked) {
  const items = checklistItems(t.description);
  if (!items.length) return;
  const keepOpen = matchItems(items, unchecked);
  const all = new Set(items.map((_, i) => i));
  for (const k of keepOpen) all.delete(k);
  t.description = setChecks(setChecks(t.description, all, true), keepOpen, false);
}

/** Who does the work: the Claude process (and, from hooks, the session id prefix). */
function who(a) {
  return { pid: Number(a.agentPid) || null, session: a.session ? String(a.session).slice(0, 80) : null, name: str(a.assignee, 80).trim() || null };
}

// ---- 1.21: the user assigns cards (one or more agents, and/or "user"); agents keep that choice
const USER = 'user';
const nameKey = (n) => String(n || '').toLowerCase().replace(/[\s_\-]+/g, '');
/** Names the user picked: trimmed, "you"/"me" become "user", no duplicates, at most 6. */
function cleanAssignees(list) {
  const out = []; const seen = new Set();
  for (const raw of Array.isArray(list) ? list : list == null ? [] : [list]) {
    let n = str(raw, 80).trim();
    if (!n) continue;
    if (['you', 'me', 'user', 'myself'].includes(n.toLowerCase())) n = USER;
    const k = nameKey(n);
    if (!k || seen.has(k)) continue;
    seen.add(k); out.push(n);
    if (out.length >= 6) break;
  }
  return out;
}
const lockedByUser = (t) => t.assignedBy === 'user' && Array.isArray(t.assignees) && t.assignees.length > 0;
const userOnly = (t) => lockedByUser(t) && t.assignees.every((n) => n === USER);
/** The agent working on the card right now (open work period), else the agent assignee. */
function workerName(t) {
  const w = (t.work || [])[(t.work || []).length - 1];
  if (w && !w.to && w.name) return w.name;
  return t.assignee && t.assignee !== USER ? t.assignee : null;
}
/** Sets the user's list (locks it) or clears it (empty list: back to the agents). */
function setAssignees(t, list) {
  const names = cleanAssignees(list);
  if (names.length) { t.assignees = names; t.assignee = names[0]; t.assignedBy = 'user'; }
  else { delete t.assignees; delete t.assignedBy; const w = t.status === 'in_progress' ? workerName(t) : null; t.assignee = w && w !== USER ? w : null; }
}
/** An agent sets the assignee: ignored while the user's list is in force. Returns false when ignored. */
function agentAssign(t, name) {
  if (lockedByUser(t)) return false;
  t.assignee = str(name, 80).trim() || null;
  return true;
}
// ---- 1.21 part 3: project options, plan approval, gate before Review, file conflicts
const projOpt = (state, project, key, dflt) => { const v = (state.projects[project] || {})[key]; return v == null ? dflt : !!v; };
/** What keeps a card out of Review: open checklist items, a failed last test run, open findings. */
function gateMissing(t) {
  const miss = [];
  const open = checklistItems(t.description).map((x, i) => (x.done ? null : i + 1)).filter(Boolean);
  if (open.length) miss.push(`checklist ${open.join(', ')} open (tick met items with check)`);
  if (t.tests && t.tests.ok === false) miss.push('tests failed');
  const f = (t.findings || []).filter((x) => !x.fixed).map((x) => x.id);
  if (f.length) miss.push(`findings ${f.join(', ')} open`);
  return miss;
}
/** Plan approval answered: approve (accept, option "Approve", dismissed) or discard the still planned cards. */
function settlePlans(state) {
  let n = 0;
  for (const q of Object.values(state.questions || {})) {
    if (!q.planFor || q.planSettled || q.status !== 'answered') continue;
    q.planSettled = true; n++;
    const ok = q.dismissed || q.decision === 'accept' || (q.decision === 'option' && /approve/i.test(q.chosenOption || '')) || (q.decision === 'answer' && /^\s*(yes|ok|approve)/i.test(q.comment || ''));
    for (const id of q.planFor) {
      const t = state.tasks[id];
      if (!t || t.planned !== q.id) continue;
      if (ok) delete t.planned;
      else { for (const k of childrenOf(state, id)) delete state.tasks[k.id]; delete state.tasks[id]; }
    }
  }
  return n;
}
/** Hook reported edits: warn when another agent's card in progress changed the same file in the last hour. */
function checkConflicts(state, t, rels) {
  const since = Date.now() - 3600000;
  const me = workerName(t); const myPid = ((t.work || [])[(t.work || []).length - 1] || {}).pid;
  for (const o of Object.values(state.tasks)) {
    if (o === t || o.project !== t.project || o.status !== 'in_progress' || o.archived || !Array.isArray(o.files)) continue;
    const ow = (o.work || [])[(o.work || []).length - 1];
    if (!ow || ow.to) continue;
    const other = workerName(o);
    if ((ow.pid && myPid && ow.pid === myPid) || (other && me && nameKey(other) === nameKey(me))) continue; // the same agent
    for (const rel of rels) {
      const f = o.files.find((x) => x.path === rel && !x.root && Date.parse(x.at) >= since);
      if (!f) continue;
      t.conflicts = Array.isArray(t.conflicts) ? t.conflicts : [];
      if (t.conflicts.some((c) => c.path === rel && c.with === o.id)) continue;
      t.conflicts.push({ path: rel, with: o.id, by: other || null, at: now() });
      o.conflicts = Array.isArray(o.conflicts) ? o.conflicts : [];
      if (!o.conflicts.some((c) => c.path === rel && c.with === t.id)) o.conflicts.push({ path: rel, with: t.id, by: me || null, at: now() });
      if (t.conflicts.length > 20) t.conflicts.splice(0, t.conflicts.length - 20);
      if (o.conflicts.length > 20) o.conflicts.splice(0, o.conflicts.length - 20);
      pushMessage(state, { kind: 'conflict', project: t.project, to: me, taskId: t.id, text: `Heads-up: ${rel} is also being changed by ${other || 'another agent'} on ${o.id}. Agree on who changes it before you go on.` });
    }
  }
}

/** Is the card free for this agent to take as its next card? 2 = assigned to it, 1 = unassigned, 0 = not for it. */
function fitsWorker(t, name) {
  const k = nameKey(name);
  const list = lockedByUser(t) ? t.assignees : t.assignee ? [t.assignee] : [];
  if (!list.length) return 1;
  return k && list.some((n) => n !== USER && nameKey(n) === k) ? 2 : 0;
}

/**
 * Work periods on a card ({ pid, session, from, to }): which agent had it in progress and when.
 * Used to show "agent stopped" and to count the tokens spent on the card. Only agent ops pass `w`.
 */
function trackWork(t, w) {
  if (!w) return;
  t.work = Array.isArray(t.work) ? t.work : [];
  let open = t.work.length && !t.work[t.work.length - 1].to ? t.work[t.work.length - 1] : null;
  if (t.status === 'in_progress') {
    if (open && w.pid && open.pid && open.pid !== w.pid) { open.to = now(); open = null; }
    const nm = w.name || (t.assignee && t.assignee !== USER ? t.assignee : null);
    if (!open) t.work.push({ pid: w.pid, session: w.session, name: nm, from: now(), to: null });
    else { if (!open.pid && w.pid) open.pid = w.pid; if (!open.session && w.session) open.session = w.session; if (!open.name && nm) open.name = nm; }
    if (t.work.length > 40) t.work.splice(0, t.work.length - 40);
  } else if (open) open.to = now();
}

function setStatus(t, status, w, unchecked) {
  if (t.status !== status) {
    // back from Finished or Review means rework: count it and keep the reason (the card's note)
    if ((t.status === 'done' || t.status === 'review') && (status === 'in_progress' || status === 'todo' || status === 'blocked')) {
      t.reworks = Array.isArray(t.reworks) ? t.reworks : [];
      t.reworks.push({ at: now(), from: t.status, by: (w && w.pid) || (w && w.session) ? (w.name || workerName(t)) : null, reason: t.note || null });
      if (t.reworks.length > 20) t.reworks.splice(0, t.reworks.length - 20);
    }
    // an agent finishing a card meets its acceptance criteria (except the ones it names)
    if (status === 'done' && w && (w.pid || w.session)) tickOnFinish(t, unchecked);
    t.status = status;
    t.finishedAt = status === 'done' ? now() : null;
    t.updatedAt = now();
    t.statusSince = now();
    // entering review: remember the card's files, so the next review sees what changed since
    if (status === 'review') {
      t.reviews = Array.isArray(t.reviews) ? t.reviews : [];
      t.reviews.push({ at: now(), by: (w && w.name) || workerName(t), files: Object.fromEntries((t.files || []).map((f) => [f.path, f.hash])) });
      if (t.reviews.length > 10) t.reviews.splice(0, t.reviews.length - 10);
    }
  }
  trackWork(t, w);
}

function childrenOf(state, id) {
  return Object.values(state.tasks).filter((t) => t.parentId === id);
}

/** Parent cards follow their children: all done → done, any progress → in progress. */
function rollup(state) {
  const parents = new Set(Object.values(state.tasks).filter((t) => t.parentId).map((t) => t.parentId));
  for (const pid of parents) {
    const p = state.tasks[pid];
    if (!p) continue;
    const kids = childrenOf(state, pid);
    if (!kids.length) continue;
    const allDone = kids.every((k) => k.status === 'done');
    const anyMoving = kids.some((k) => k.status === 'in_progress' || k.status === 'review' || k.status === 'done');
    if (allDone) { if (p.status !== 'done') tickOnFinish(p, null); setStatus(p, 'done'); }
    else if (p.status === 'done' || (p.status === 'todo' && anyMoving)) setStatus(p, 'in_progress');
  }
}

/** The plan limits the board shows, according to the selected source. */
function effectiveLimits(state) {
  const by = state.limitsBySource || {};
  if (!by.statusline && state.limits) by.statusline = state.limits; // data from v1.2
  const source = (state.limitsConfig && state.limitsConfig.source) || 'statusline';
  let pick = null;
  if (source === 'statusline') pick = by.statusline ? ['statusline', by.statusline] : null;
  else if (source === 'api') pick = by.api ? ['api', by.api] : null;
  else {
    const c = [['statusline', by.statusline], ['api', by.api]].filter((x) => x[1]).sort((x, y) => y[1].updatedAt - x[1].updatedAt);
    pick = c[0] || null;
  }
  return pick ? { ...pick[1], source: pick[0] } : null;
}

function brief(t) {
  return { id: t.id, title: t.title, status: t.status, assignee: t.assignee, parentId: t.parentId, ...(lockedByUser(t) ? { assignees: t.assignees.slice() } : {}) };
}


// ---- 1.18: spec links, dependencies, traces (files, tests), review rounds, findings, messages

/** Spec link relative to the project ("docs/spec.md#heading"); absolute paths inside the project are made relative. */
function cleanSpec(v, project) {
  let s = str(v, 300).trim();
  if (!s) return null;
  if (project && s.startsWith(project.replace(/[\\/]+$/, '') + '/')) s = s.slice(project.replace(/[\\/]+$/, '').length + 1);
  const file = s.split('#')[0];
  if (/^[a-z]+:\/\//i.test(s) || file.startsWith('/') || /^[a-z]:/i.test(file) || file.split(/[\\/]/).includes('..')) throw new Error('spec must be a path inside the project, e.g. docs/spec.md#section');
  return s;
}
function cleanDeps(state, t, list) {
  const ids = [];
  for (const x of Array.isArray(list) ? list : list == null || list === '' ? [] : [list]) {
    if (x == null || x === '') continue;
    const id = resolveId(state, x);
    if (id === t.id) continue;
    if (state.tasks[id].project !== t.project) throw new Error(`${id} belongs to another project`);
    if (!ids.includes(id)) ids.push(id);
  }
  return ids.length ? ids.slice(0, 20) : undefined;
}
function openDeps(state, t) { return (t.dependsOn || []).filter((id) => state.tasks[id] && state.tasks[id].status !== 'done'); }
function relPath(project, file) {
  let f = String(file || '').replace(/\\/g, '/');
  const root = String(project || '').replace(/\\/g, '/').replace(/\/+$/, '');
  if (root && f.startsWith(root + '/')) f = f.slice(root.length + 1);
  else if (f.startsWith('/') || /^[a-z]:/i.test(f)) return null; // outside the project
  return f.split('/').includes('..') ? null : f.slice(0, 300);
}
/**
 * The cards a hook's file edit or test run belongs to. Real cards come first: the agent's own todo items
 * (mirrored cards) and parent cards are in progress too, and must not take the files from the card the
 * work is for, nor hide it when that card was started by another session (its process id then differs).
 */
function traceCards(state, a) {
  const pids = new Set((a.pids || []).map(Number).filter(Boolean));
  const all = Object.values(state.tasks);
  const parents = new Set(all.map((t) => t.parentId).filter(Boolean));
  const prog = all.filter((t) => t.project === a.project && t.status === 'in_progress' && !t.archived && !parents.has(t.id));
  const mine = (t) => { const w = (t.work || [])[(t.work || []).length - 1]; return w && !w.to && w.pid && pids.has(w.pid); };
  const real = prog.filter((t) => t.source !== 'mirror');
  const realMine = real.filter(mine);
  if (realMine.length) return realMine;
  if (real.length === 1) return real;
  if (real.length) return [];
  const mirrored = prog.filter(mine);
  return mirrored.length ? mirrored : prog.length === 1 ? prog : [];
}
const SEVERITIES = ['high', 'medium', 'low'];
function addFindings(t, list, by, round) {
  t.findings = Array.isArray(t.findings) ? t.findings : [];
  let n = t.findings.reduce((m, f) => Math.max(m, Number(String(f.id).slice(1)) || 0), 0);
  const added = [];
  for (const raw of (Array.isArray(list) ? list : [list]).slice(0, 30)) {
    const f = typeof raw === 'string' ? { text: raw } : raw || {};
    const text = str(f.text, 600).trim();
    if (!text) continue;
    const sev = String(f.severity || '').toLowerCase();
    const item = { id: `F${++n}`, text, file: str(f.file, 300).trim() || null, line: Number(f.line) || null, severity: SEVERITIES.includes(sev) ? sev : 'medium', by: str(by, 80) || null, at: now(), round: round || 1, fixed: false, fixedAt: null, fixedBy: null };
    t.findings.push(item); added.push(item.id);
  }
  if (t.findings.length > 100) t.findings.splice(0, t.findings.length - 100);
  return added;
}
function setFixed(t, ids, by, value = true) {
  const want = new Set((Array.isArray(ids) ? ids : [ids]).map((x) => String(x).trim().toUpperCase()));
  const hit = [];
  for (const f of t.findings || []) if (want.has(f.id)) { f.fixed = !!value; f.fixedAt = value ? now() : null; f.fixedBy = value ? str(by, 80) || null : null; hit.push(f.id); }
  return hit;
}
const reviewRound = (t) => (t.reviews || []).length || 1;
/** Files of the card changed since the last review round (all card files before the first review). */
function changedSinceReview(t) {
  const files = t.files || [];
  const list = t.reviews || [];
  // while in review, the newest snapshot is this round itself: compare with the round before
  const last = t.status === 'review' ? list[list.length - 2] : list[list.length - 1];
  if (!last) return { first: true, since: null, files: files.map((f) => f.path) };
  return { first: false, since: last.at, files: files.filter((f) => last.files[f.path] !== f.hash).map((f) => f.path) };
}
/** Questions linked to the card that were answered after its work began (and before it was finished). */
function scopeChanges(state, t) {
  const start = (t.work || [])[0] && (t.work || [])[0].from;
  if (!start) return [];
  return Object.values(state.questions || {}).filter((q) => q.taskId === t.id && q.answeredAt && q.answeredAt > start && (!t.finishedAt || q.answeredAt < t.finishedAt) && q.kind !== 'TestPlan' && !q.dismissed);
}
/** Process ids an agent worked under in a project (to deliver messages to its session). */
function agentPids(state, project, name) {
  const n = String(name || '').toLowerCase(); const pids = new Set();
  for (const t of Object.values(state.tasks)) {
    if (t.project !== project) continue;
    for (const w of t.work || []) if (w.pid && String(w.name || t.assignee || '').toLowerCase() === n) pids.add(w.pid);
  }
  return pids;
}
/** Is a message / pause for this agent meant for the calling session (process ids of the caller)? */
function reachesCaller(state, m, a) {
  const pids = new Set((a.pids || []).map(Number).filter(Boolean));
  // 1.23: chat messages go to one session (by session id, else its Claude process)
  if (m.session) return !!((a.session && String(a.session) === m.session) || (m.pid && pids.has(Number(m.pid))));
  const live = a.livePids ? new Set(a.livePids.map(Number)) : null;
  const sameProject = a.project && m.project === a.project;
  if (a.agentType && m.to && String(a.agentType).toLowerCase() !== String(m.to).toLowerCase()) return false;
  const target = [...agentPids(state, m.project, m.to)];
  if (!target.length || !pids.size) return sameProject;
  if (target.some((p) => pids.has(p))) return true;
  // the agent's processes are all gone (restart): any session of the project takes it
  return sameProject && live != null && !target.some((p) => live.has(p));
}
function pushMessage(state, m) {
  state.messages = Array.isArray(state.messages) ? state.messages : [];
  state.nextMid = state.nextMid || 1;
  const msg = { id: `M-${state.nextMid++}`, kind: m.kind || 'message', project: m.project, to: str(m.to, 80) || null, taskId: m.taskId || null, ...(m.qid ? { qid: m.qid } : {}), text: str(m.text, m.kind === 'chat' ? 4000 : 500).trim(), ...(m.session ? { session: str(m.session, 80), pid: Number(m.pid) || null } : {}), at: now(), delivered: false, deliveredAt: null };
  state.messages.push(msg);
  // keep all undelivered, and the latest 100 delivered
  const done = state.messages.filter((x) => x.delivered);
  if (done.length > 100) { const drop = new Set(done.slice(0, done.length - 100).map((x) => x.id)); state.messages = state.messages.filter((x) => !drop.has(x.id)); }
  return msg;
}
/** A "parked for later" notice the agent has not received yet is no longer needed. */
function dropLaterNotice(state, qid) {
  if (!Array.isArray(state.messages)) return;
  state.messages = state.messages.filter((m) => !(m.kind === 'later' && m.qid === qid && !m.delivered));
}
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

function messageText(m) {
  if (m.kind === 'pause') return m.text;
  if (m.kind === 'budget' || m.kind === 'later' || m.kind === 'conflict') return m.text;
  if (m.kind === 'chat') return `The user wrote to you in the taskboard chat: ${m.text}`;
  return `Message from the user${m.to ? ` to ${m.to}` : ''}${m.taskId ? ` (${m.taskId})` : ''}: ${m.text}`;
}
/** 1.21: a release as Markdown: changelog draft (card titles and results) and test plan draft (the cards' test plan checks). */
function releaseMarkdown(state, r) {
  const name = (state.projects[r.project] || {}).name || r.project;
  const cards = r.cards.map((id) => state.tasks[id]).filter(Boolean);
  const lines = ['<!-- taskboard release -->', `# ${name} ${r.version}`, '', `Draft from the taskboard, ${String(r.at).slice(0, 10)}. ${cards.length} card${cards.length === 1 ? '' : 's'}.`, '', '## Changelog', ''];
  for (const t of cards) lines.push(`- ${t.title}${t.note ? ` — ${String(t.note).replace(/\s+/g, ' ').slice(0, 200)}` : ''} (${t.id})`);
  lines.push('', '## Test plan', '');
  for (const t of cards) {
    const plans = Object.values(state.questions || {}).filter((q) => q.taskId === t.id && q.kind === 'TestPlan' && !q.hidden).sort((x, y) => String(x.createdAt).localeCompare(String(y.createdAt)));
    const last = plans[plans.length - 1];
    const items = [];
    if (last) (last.spec.sections || []).forEach((sec) => sec.items.forEach((it) => items.push(it.label)));
    else checklistItems(t.description).forEach((it) => items.push(it.text));
    if (!items.length) continue;
    lines.push(`### ${t.id} ${t.title}`, '', ...items.map((x) => `- [ ] ${x}`), '');
  }
  return lines.join('\n');
}

/** Decision log of a project as Markdown (also written to DECISIONS.md on request). */
function decisionsMarkdown(state, project) {
  const qs = Object.values(state.questions || {}).filter((q) => q.project === project && q.status === 'answered' && !q.hidden && q.kind !== 'TestPlan')
    .sort((a, b) => String(b.answeredAt).localeCompare(String(a.answeredAt)));
  const name = (state.projects[project] || {}).name || project;
  const lines = ['<!-- taskboard decisions -->', `# Decisions: ${name}`, '', `Answered questions from the Taskboard, newest first (${qs.length}).`, ''];
  for (const q of qs) {
    const t = q.taskId && state.tasks[q.taskId];
    lines.push(`## ${q.question.replace(/\n/g, ' ')}`, '', `- **Answer:** ${String(q.answer || '').replace(/\n/g, ' ')}`, `- **Asked by:** ${q.askedBy || 'agent'}${t ? ` · **Card:** ${t.id} ${t.title}` : ''}`, `- **Date:** ${String(q.answeredAt).slice(0, 16).replace('T', ' ')}`, '');
  }
  return lines.join('\n');
}

/** Plan approval (project option): the new cards wait as "planned" and the user gets one question. */
function askPlan(state, a, project, created, parentId) {
  if (!(a.agentPid || a.session) || !created.length || !projOpt(state, project, 'approvePlans', false)) return null;
  const ids = created.map((c) => c.id);
  const titles = created.slice(0, 8).map((c) => `- ${c.id} ${c.title}`).join('\n') + (created.length > 8 ? `\n- … ${created.length - 8} more` : '');
  const q = ops.ask(state, {
    project, question: `Approve the plan${parentId ? ` for ${parentId}` : ''}: ${ids[0]}${ids.length > 1 ? ` to ${ids[ids.length - 1]}` : ''} (${ids.length} card${ids.length > 1 ? 's' : ''})?`,
    details: `${titles}\n\nEdit or delete cards on the board first if you like. Reject discards the cards still planned; your comment goes to the agent.`,
    recommendation: 'Approve the plan', askedBy: str(a.askedBy || a.assignee, 80) || null, askerPid: Number(a.askerPid) || Number(a.agentPid) || null,
    taskId: parentId || null,
  });
  state.questions[q.id].planFor = ids;
  for (const id of ids) state.tasks[id].planned = q.id;
  return q.id;
}

/** Start a card and tell the agent what it needs: spec link, open dependencies, and where the last session stopped. */
function startCard(state, t, a) {
  const isAgent = !!(a.agentPid || a.session);
  if (isAgent && t.planned) throw new Error(`${t.id} waits for the user's plan approval (${t.planned}). Call board_wait for the answer.`);
  if (isAgent && userOnly(t)) throw new Error(`${t.id} is assigned to the user on the board. Leave it to them, or ask them to add you to the card.`);
  const hadWork = (t.work || []).length > 0;
  const prevNote = t.note;
  if (a.assignee) { if (isAgent) agentAssign(t, a.assignee); else setAssignees(t, [a.assignee]); }
  if (a.note !== undefined) t.note = str(a.note, 1000) || null;
  setStatus(t, 'in_progress', who(a));
  t.archived = false;
  const out = { ...brief(t), spec: t.spec || null, waitsFor: openDeps(state, t) };
  if (isAgent && lockedByUser(t) && a.assignee && fitsWorker(t, a.assignee) !== 2) out.userAssigned = t.assignees.map((n) => (n === USER ? 'the user' : n));
  if (hadWork) {
    const open = checklistItems(t.description).map((x, i) => (x.done ? null : i + 1)).filter(Boolean);
    const files = (t.files || []).slice(-10).map((f) => f.path.split('/').pop());
    out.handover = { note: prevNote || null, open, files, moreFiles: Math.max(0, (t.files || []).length - 10), findings: (t.findings || []).filter((f) => !f.fixed).map((f) => f.id) };
  }
  const ck = checklistItems(t.description);
  if (ck.length) out.checklist = { done: ck.filter((x) => x.done).length, total: ck.length };
  return out;
}

function planNodes(state, nodes, base, parentId, out) {
  if (!Array.isArray(nodes)) throw new Error('tasks must be an array');
  for (const n of nodes) {
    const t = createTask(state, { ...base, ...n, parentId, source: base.source });
    out.push(brief(t));
    if (Array.isArray(n.subtasks) && n.subtasks.length) planNodes(state, n.subtasks, base, t.id, out);
  }
}

function findExternal(state, key) {
  return Object.values(state.tasks).find((t) => t.externalKey === key) || null;
}

function resolveQid(state, id) {
  let key = String(id ?? '').trim().toUpperCase();
  if (/^\d+$/.test(key)) key = `Q-${key}`;
  if (!state.questions[key]) throw new Error(`Question ${id} not found`);
  return key;
}

/** Question text for duplicate detection: case, punctuation and a leading "Q148:" style prefix ignored. */
function normQuestion(text) {
  return String(text || '').toLowerCase().replace(/^\s*\[?[a-z]{0,4}-?\d+\]?\s*[:.)-]\s*/, '').replace(/[^a-z0-9äöüß]+/g, ' ').trim();
}

/** Open questions that duplicate q (pushed again with q's board id or q's own id) get q's answer. */
function settleDuplicates(state, q) {
  const keys = new Set([q.id, (q.externalId || '').toUpperCase()].filter(Boolean));
  for (const d of Object.values(state.questions)) {
    if (d === q || d.status !== 'open' || d.project !== q.project) continue;
    if (!keys.has((d.externalId || '').toUpperCase())) continue;
    Object.assign(d, {
      status: 'answered', decision: q.decision, comment: `Same question as ${q.id}${q.comment ? ` — ${q.comment}` : ''}`,
      chosenOption: q.chosenOption || null, answer: q.answer, dismissed: !!q.dismissed,
      answeredAt: now(), delivered: true, deliveredAt: now(), duplicateOf: q.id,
    });
  }
}

/** Open duplicates of any answered question get its answer (returns how many were settled). */
function settleAllDuplicates(state) {
  let n = 0;
  // open copies of open questions (pushed again with the board id as own id): keep only the original
  for (const d of Object.values(state.questions)) {
    if (d.status !== 'open' || d.hidden || !d.externalId) continue;
    const orig = state.questions[(d.externalId || '').toUpperCase()];
    if (orig && orig !== d && orig.project === d.project && orig.status === 'open' && !orig.hidden) {
      d.hidden = true; d.duplicateOf = orig.id;
      if (d.askerPid) orig.askerPid = d.askerPid; // the answer goes to the session that asked last
      n++;
    }
  }
  for (const q of Object.values(state.questions)) {
    if (q.status !== 'answered' || q.duplicateOf) continue;
    const before = Object.values(state.questions).filter((d) => d.status === 'open').length;
    settleDuplicates(state, q);
    n += before - Object.values(state.questions).filter((d) => d.status === 'open').length;
  }
  return n;
}

function deliver(state, q) {
  if (q.status === 'answered' && !q.delivered) { q.delivered = true; q.deliveredAt = now(); }
  settleDuplicates(state, q);
}

function qBrief(q) {
  return {
    id: q.id, externalId: q.externalId || null, kind: a2ui.legacyKind(q), question: q.question, taskId: q.taskId, status: q.status,
    decision: q.decision || null, comment: q.comment || null, answer: q.answer, dismissed: !!q.dismissed, later: !!q.later,
  };
}

/** Human-readable answer the agent receives. */
function composeAnswer(q, decision, text, option) {
  const t = (text || '').trim();
  switch (decision) {
    case 'accept': return `ACCEPTED${q.recommendation ? ' the recommendation' : ''}${t ? ` — comment: ${t}` : ''}`;
    case 'reject': return `REJECTED${q.recommendation ? ' the recommendation' : ''}${t ? ` — instead: ${t}` : ' — no alternative given, propose another option or ask again'}`;
    case 'option': {
      const o = (q.options || []).map(normOption).find((x) => x && x.label === option);
      const kind = o && o.type !== 'neutral' ? ` (${o.type})` : '';
      return `CHOSE: ${option}${kind}${o && o.recommended ? ' — your recommended option' : ''}${t ? ` — comment: ${t}` : ''}`;
    }
    default: return t;
  }
}

const ACCEPT_RE = /^(yes|ok|okay|accept|approve|agree|go ahead|do it|ja|einverstanden|passt)\b/i;
const REJECT_RE = /^(no|reject|decline|don'?t|do not|cancel|skip|stop|nein|ablehnen)\b/i;
const RECOMMENDED_RE = /\s*[([]\s*(recommended|empfohlen|empfehlung)\s*[)\]]\s*/i;

/** Options are { label, type: accept | reject | neutral, recommended, description }; plain strings are typed by their wording. */
function normOption(o) {
  if (o == null) return null;
  let label;
  let type = null;
  let recommended = false;
  let description = null;
  if (typeof o === 'string') label = o;
  else {
    label = o.label || o.title || o.value || '';
    type = ['accept', 'reject', 'neutral'].includes(o.type) ? o.type : null;
    recommended = !!o.recommended;
    description = str(o.description, 1500).trim() || null;
  }
  label = str(label, 300).trim();
  if (RECOMMENDED_RE.test(label)) { recommended = true; label = label.replace(RECOMMENDED_RE, ' ').trim(); }
  if (!label) return null;
  if (!type) type = ACCEPT_RE.test(label) ? 'accept' : REJECT_RE.test(label) ? 'reject' : 'neutral';
  return { label, type, recommended, description };
}

/** Summary text and A2UI action context for answers to the structured catalog components. */
function structuredAnswer(q, decision, context, comment) {
  const c = context && typeof context === 'object' ? context : {};
  const spec = q.spec || {};
  const list = (v) => (Array.isArray(v) ? v.map((x) => str(x, 300)).filter(Boolean).slice(0, 30) : []);
  let summary;
  let ctx;
  if (decision === 'acknowledge') { summary = 'ACKNOWLEDGED'; ctx = {}; }
  else switch (q.kind) {
    case 'MultiChoice': {
      const allowed = new Set((spec.options || []).map((o) => o.label));
      const selected = list(c.selected).filter((x) => allowed.has(x));
      summary = `SELECTED: ${selected.length ? selected.join(', ') : 'nothing'}`;
      ctx = { selected };
      break;
    }
    case 'Checklist': {
      const all = (spec.items || []).map((i) => i.label);
      const checked = list(c.checked).filter((x) => all.includes(x));
      const unchecked = all.filter((x) => !checked.includes(x));
      summary = `CHECKED: ${checked.length ? checked.join(', ') : 'nothing'}${unchecked.length ? ` — NOT CHECKED: ${unchecked.join(', ')}` : ''}`;
      ctx = { checked, unchecked };
      break;
    }
    case 'Form': {
      const values = {};
      for (const f of spec.fields || []) {
        let v = c.values ? c.values[f.name] : undefined;
        if (f.type === 'boolean') v = !!v;
        else if (f.type === 'number') v = v === '' || v == null ? null : Number(v);
        else v = v == null ? '' : str(v, 2000);
        if (f.required && (v === '' || v == null)) throw new Error(`${f.label} is required`);
        values[f.name] = v;
      }
      summary = `FORM: ${(spec.fields || []).map((f) => `${f.label}=${values[f.name] === '' || values[f.name] == null ? '—' : values[f.name]}`).join('; ')}`;
      ctx = { values };
      break;
    }
    case 'Range': {
      const v = Number(c.value);
      if (!Number.isFinite(v)) throw new Error('value is required');
      const value = Math.min(spec.max, Math.max(spec.min, v));
      summary = `VALUE: ${value}${spec.unit ? ` ${spec.unit}` : ''}`;
      ctx = { value, ...(spec.unit ? { unit: spec.unit } : {}) };
      break;
    }
    case 'DateTime': {
      const value = str(c.value, 40);
      if (!value) throw new Error('value is required');
      summary = `${spec.mode === 'time' ? 'TIME' : 'DATE'}: ${value}`;
      ctx = { value };
      break;
    }
    case 'Ranking': {
      const items = spec.items || [];
      const order = list(c.order).filter((x) => items.includes(x));
      for (const it of items) if (!order.includes(it)) order.push(it);
      summary = `ORDER: ${order.map((x, i) => `${i + 1}. ${x}`).join(', ')}`;
      ctx = { order };
      break;
    }
    case 'TestPlan': {
      // items are numbered "section.item" (1.1, 1.2, 2.1 …) in the order the agent sent them
      const all = [];
      (spec.sections || []).forEach((sec, i) => sec.items.forEach((it, j) => all.push({ id: `${i + 1}.${j + 1}`, label: it.label })));
      const ids = new Set(all.map((x) => x.id));
      const passed = list(c.passed).filter((x) => ids.has(x));
      const open = all.filter((x) => !passed.includes(x.id));
      summary = open.length
        ? `TEST PLAN: ${passed.length} of ${all.length} passed — OPEN: ${open.map((x) => `${x.id} ${x.label}`).join('; ')}`
        : `TEST PLAN: all ${all.length} passed`;
      ctx = { passed, open: open.map((x) => x.id), total: all.length };
      break;
    }
    default: throw new Error(`no structured answer for ${q.kind || 'this question'}`);
  }
  const t = (comment || '').trim();
  return { summary: `${summary}${t ? ` — comment: ${t}` : ''}`, context: { ...ctx, ...(t ? { comment: t } : {}) } };
}

/** Legacy fields kept in sync with a component, so older plugin versions still show the question. */
function legacyFields(kind, spec) {
  return {
    question: spec.question,
    details: spec.details || null,
    recommendation: spec.recommendation || null,
    options: kind === 'Decision' ? (spec.options || []).map(normOption).filter(Boolean) : [],
  };
}

function findByExternal(state, project, externalId) {
  const up = String(externalId || '').toUpperCase();
  return Object.values(state.questions).find((q) => q.project === project && !q.hidden && ((q.externalId || '').toUpperCase() === up));
}

function questionFields(a) {
  return {
    question: str(a.question || a.description || a.title, 2000).trim(),
    details: str(a.details || (a.question && a.description && a.description !== a.question ? a.description : ''), 4000) || null,
    recommendation: str(a.recommendation, 2000).trim() || null,
    options: Array.isArray(a.options) ? a.options.map(normOption).filter(Boolean).slice(0, 10) : [],
    blocking: !!a.blocking,
  };
}

const ops = {
  // ---- plan limits forwarded by the status line bridge (account-wide, latest wins) ----

  limits(state, a) {
    const clean = (w) => (w && typeof w.used === 'number' ? {
      used: Math.max(0, Math.min(1000, w.used)),
      resetsAt: Number(w.resetsAt) || null,
      usedUsd: w.usedUsd != null ? Number(w.usedUsd) : undefined,
      limitUsd: w.limitUsd != null ? Number(w.limitUsd) : undefined,
      period: w.period ? str(w.period, 40) : undefined,
    } : null);
    const next = { five_hour: clean(a.five_hour), seven_day: clean(a.seven_day), spend_limit: clean(a.spend_limit) };
    state.limitsBySource = state.limitsBySource || {};
    const prev = state.limitsBySource.statusline || null;
    const at = Number(a.at) || Date.now();
    if (prev && prev.updatedAt > at) return { __noChange: true, ignored: 'older' };
    const same = prev && JSON.stringify([prev.five_hour, prev.seven_day, prev.spend_limit]) === JSON.stringify([next.five_hour, next.seven_day, next.spend_limit]);
    // keep windows the latest report doesn't carry (Claude Code drops a window after it resets)
    for (const k of Object.keys(next)) if (!next[k] && prev && prev[k] && prev[k].resetsAt && prev[k].resetsAt > Date.now()) next[k] = prev[k];
    const entry = { ...next, updatedAt: at };
    state.limitsBySource.statusline = entry;
    state.bridge = { ...(state.bridge || {}), lastSeen: at, hasRateLimits: true };
    if (same && prev && at - (prev.notifiedAt || 0) < 30000) { entry.notifiedAt = prev.notifiedAt; return { __noChange: true }; }
    entry.notifiedAt = at;
    return { ok: true };
  },

  limitsGet(state) { return effectiveLimits(state); },

  /** Result of a usage-API poll (sent by the leader's poller). */
  limitsApiResult(state, a) {
    state.limitsBySource = state.limitsBySource || {};
    state.limitsStatus = state.limitsStatus || {};
    const at = Number(a.at) || Date.now();
    if (!a.ok) {
      const prevErr = state.limitsStatus.api && state.limitsStatus.api.error;
      state.limitsStatus.api = { ok: false, error: str(a.error, 300), at };
      return prevErr === state.limitsStatus.api.error ? { __noChange: true } : { ok: true };
    }
    state.limitsBySource.api = { five_hour: a.five_hour || null, seven_day: a.seven_day || null, spend_limit: null, updatedAt: at };
    state.limitsStatus.api = { ok: true, at };
    return { ok: true };
  },

  setLimitsSource(state, a) {
    const source = ['statusline', 'api', 'both'].includes(a.source) ? a.source : 'statusline';
    state.limitsConfig = { ...(state.limitsConfig || {}), source };
    if (source === 'statusline' && state.limitsStatus) delete state.limitsStatus.api;
    return { source };
  },

  bridgePing(state, a) {
    const prev = state.bridge || {};
    const at = Number(a.at) || Date.now();
    state.bridge = { lastSeen: at, hasRateLimits: !!a.hasRateLimits, version: a.version ? str(a.version, 40) : prev.version || null };
    if (prev.hasRateLimits === state.bridge.hasRateLimits && at - (prev.lastSeen || 0) < 30000) return { __noChange: true };
    return { ok: true };
  },

  // ---- questions: agents ask, the user answers in the UI ----

  ask(state, a) {
    registerProject(state, a.project, a.projectName);
    const f = questionFields(a);
    if (!f.question) throw new Error('question (or description) is required');
    const taskId = a.taskId ? resolveId(state, a.taskId) : null;
    const project = taskId ? state.tasks[taskId].project : a.project;
    const externalId = str(a.externalId, 80).trim() || null;
    if (externalId) {
      // same id pushed again (e.g. from a questions file): update an open question, never duplicate
      const up = externalId.toUpperCase();
      const existing = Object.values(state.questions).find((q) => q.project === project && !q.hidden && ((q.externalId || '').toUpperCase() === up || q.id === up));
      if (existing) {
        if (existing.status === 'open') {
          Object.assign(existing, f, { taskId: taskId || existing.taskId, askerPid: Number(a.askerPid) || existing.askerPid });
          return { ...qBrief(existing), existing: true };
        }
        deliver(state, existing); // the agent receives the answer right here
        return { ...qBrief(existing), existing: true };
      }
    }
    // same question text in the same project (re-asked without an id, e.g. after a restart): reuse it
    const norm = normQuestion(f.question);
    if (norm.length >= 8) {
      const same = Object.values(state.questions).find((q) => q.project === project && !q.hidden && normQuestion(q.question) === norm);
      if (same) {
        if (same.status === 'open') { Object.assign(same, { ...f, question: same.question }, { askerPid: Number(a.askerPid) || same.askerPid }); if (externalId && !same.externalId) same.externalId = externalId; }
        else deliver(state, same);
        return { ...qBrief(same), existing: true };
      }
    }
    const id = `Q-${state.nextQid++}`;
    state.questions[id] = {
      id, externalId, project, taskId, ...f,
      askedBy: str(a.askedBy, 80).trim() || null, askerPid: Number(a.askerPid) || null,
      status: 'open', decision: null, comment: null, answer: null, dismissed: false, delivered: false, hidden: false,
      createdAt: now(), answeredAt: null, deliveredAt: null,
    };
    return qBrief(state.questions[id]);
  },

  /** A2UI createSurface with a taskboard catalog component (validated in a2ui.js). */
  askComponent(state, a) {
    const r = ops.ask(state, { ...a, ...legacyFields(a.kind, a.spec), options: a.kind === 'Decision' ? a.spec.options : [] });
    const q = state.questions[r.id];
    if (q.status === 'open') { q.kind = a.kind; q.spec = a.spec; Object.assign(q, legacyFields(a.kind, a.spec)); }
    return { ...qBrief(q), existing: !!r.existing };
  },

  /** A2UI updateComponents: change an open question. */
  updateComponent(state, a) {
    const q = findByExternal(state, a.project, a.externalId);
    if (!q) throw new Error(`surface "${a.externalId}" not found`);
    if (q.status !== 'open') return { ...qBrief(q), existing: true };
    Object.assign(q, { kind: a.kind, spec: a.spec }, legacyFields(a.kind, a.spec));
    return { ...qBrief(q), existing: true };
  },

  /** A2UI deleteSurface: the agent withdraws a question. */
  deleteSurface(state, a) {
    const q = findByExternal(state, a.project, a.externalId);
    if (!q) throw new Error(`surface "${a.externalId}" not found`);
    q.hidden = true;
    dropLaterNotice(state, q.id);
    return { id: q.id, deleted: true };
  },

  askMany(state, a) {
    if (!Array.isArray(a.questions) || !a.questions.length) throw new Error('questions must be a non-empty array');
    const out = [];
    for (const q of a.questions.slice(0, 50)) {
      out.push(ops.ask(state, { ...q, externalId: q.externalId || q.id, project: a.project, projectName: a.projectName, askedBy: q.askedBy || a.askedBy, askerPid: a.askerPid }));
    }
    return { questions: out };
  },

  /** Status and answers of specific questions (board ids like Q-3 or the agent's own ids), delivered before or not. */
  questionStatus(state, a) {
    const want = (a.ids || []).map((x) => String(x).trim().toUpperCase()).filter(Boolean);
    const out = [];
    for (const w of want) {
      const q = state.questions[w] || state.questions[/^\d+$/.test(w) ? `Q-${w}` : '']
        || Object.values(state.questions).find((x) => (x.externalId || '').toUpperCase() === w && (!a.project || x.project === a.project))
        || Object.values(state.questions).find((x) => (x.externalId || '').toUpperCase() === w);
      if (!q) { out.push({ id: w, missing: true }); continue; }
      deliver(state, q);
      const b = qBrief(q);
      if (q.kind === 'TestPlan') b.items = []; // 1.21: numbered checks, for an agent that runs the test itself
      if (q.kind === 'TestPlan') (q.spec.sections || []).forEach((sec, i) => sec.items.forEach((x, j) => b.items.push(`${i + 1}.${j + 1} ${x.label}`)));
      out.push(b);
    }
    return { questions: out };
  },

  /** A2UI action messages for answered questions (by board or own ids, or all undelivered of a project). */
  a2uiActions(state, a) {
    const ids = (a.ids || []).map((x) => String(x).toUpperCase());
    const out = [];
    for (const q of Object.values(state.questions)) {
      if (q.status !== 'answered' || (a.project && q.project !== a.project)) continue;
      if (ids.length ? !(ids.includes(q.id) || ids.includes((q.externalId || '').toUpperCase())) : q.delivered) continue;
      deliver(state, q);
      out.push(a2ui.actionMessage(q));
    }
    return { messages: out };
  },

  /** Open and answered questions of a project (for syncing a local questions file). */
  listQuestions(state, a) {
    return { questions: Object.values(state.questions).filter((q) => !a.project || q.project === a.project).map(qBrief) };
  },

  answer(state, a) {
    const q = state.questions[resolveQid(state, a.id)];
    const decision = ['accept', 'reject', 'option', 'answer', 'submit', 'acknowledge'].includes(a.decision) ? a.decision : 'answer';
    const text = str(a.text != null ? a.text : a.answer, 4000).trim();
    const option = str(a.option, 300).trim();
    const files = cleanAttachments(a.attachments);
    const ctxFiles = files.length ? { attachments: files.map((f) => f.path) } : {};
    if (decision === 'submit' || decision === 'acknowledge') {
      const r = structuredAnswer(q, decision, a.context, text);
      Object.assign(q, {
        status: 'answered', decision, comment: text || null, chosenOption: null, answer: withFiles(r.summary, files), answerContext: { ...r.context, ...ctxFiles },
        attachments: files, dismissed: false, later: null, answeredAt: now(), delivered: false, deliveredAt: null, answeredBy: null,
      });
      dropLaterNotice(state, q.id);
      // open points of a user test become findings on the card (once per test plan)
      const t = q.kind === 'TestPlan' && q.taskId && state.tasks[q.taskId];
      if (t && !q.findingsAdded && (r.context.open || []).length) {
        const labels = {}; (q.spec.sections || []).forEach((sec, i) => sec.items.forEach((it, j) => { labels[`${i + 1}.${j + 1}`] = it.label; }));
        const round = Object.values(state.questions).filter((x) => x.taskId === t.id && x.kind === 'TestPlan' && !x.hidden).length;
        addFindings(t, r.context.open.map((id, i) => ({ text: `${id} ${labels[id] || ''}`.trim() + (i === 0 && r.context.comment ? ` (comment: ${r.context.comment})` : '') + (i === 0 && files.length ? ` (files: ${files.map((f) => f.path).join(', ')})` : ''), severity: 'medium' })), 'user test', round);
        q.findingsAdded = true;
      }
      return qBrief(q);
    }
    if (decision === 'answer' && !text && !files.length) throw new Error('answer text is required');
    if (decision === 'option' && !option) throw new Error('option is required');
    Object.assign(q, {
      status: 'answered', decision, comment: text || null, chosenOption: option || null,
      answer: withFiles(composeAnswer(q, decision, text || (decision === 'answer' ? 'See the attached files.' : ''), option), files),
      answerContext: { decision, ...(option ? { choice: option } : {}), ...(text ? { comment: text } : {}), ...ctxFiles },
      attachments: files, dismissed: false, later: null, answeredAt: now(), delivered: false, deliveredAt: null, answeredBy: null,
    });
    dropLaterNotice(state, q.id);
    return qBrief(q);
  },

  /**
   * 1.21: an agent answers or closes questions and test plans itself, when the user told it to in the chat.
   * items: [{ id, answer?, passed?: ["1.1"] | "all", comment? }]. Test plans may be recorded again (the earlier result is kept in prevAnswer).
   */
  agentAnswer(state, a) {
    const by = str(a.by, 80).trim() || 'agent';
    const pid = Number(a.agentPid) || null;
    const out = [];
    for (const it of Array.isArray(a.items) ? a.items.slice(0, 30) : []) {
      let q;
      try { q = state.questions[resolveQid(state, it && it.id)]; } catch {
        const ext = findByExternal(state, a.project, it && it.id); if (!ext) { out.push({ id: String((it && it.id) || ''), error: 'not found' }); continue; } q = ext;
      }
      const isTest = q.kind === 'TestPlan';
      if (q.status !== 'open' && !isTest) { out.push({ id: q.id, error: `already answered: ${String(q.answer || '').slice(0, 80)}` }); continue; }
      const comment = str(it.comment, 2000).trim();
      if (q.status !== 'open') q.prevAnswer = { answer: q.answer, answerContext: q.answerContext || null, answeredAt: q.answeredAt, answeredBy: q.answeredBy || 'user', attachments: q.attachments || [] };
      if (isTest) {
        const ids = []; (q.spec.sections || []).forEach((sec, i) => sec.items.forEach((x, j) => ids.push(`${i + 1}.${j + 1}`)));
        const passed = it.passed === 'all' || it.passed === true ? ids : Array.isArray(it.passed) ? it.passed.map((x) => String(x).trim()) : [];
        const r = structuredAnswer(q, 'submit', { passed }, comment);
        Object.assign(q, { status: 'answered', decision: 'submit', comment: comment || null, chosenOption: null, answer: r.summary, answerContext: r.context, attachments: [], dismissed: false, later: null, answeredAt: now(), answeredBy: by });
        const t = q.taskId && state.tasks[q.taskId];
        if (t && !q.findingsAdded && (r.context.open || []).length) {
          const labels = {}; (q.spec.sections || []).forEach((sec, i) => sec.items.forEach((x, j) => { labels[`${i + 1}.${j + 1}`] = x.label; }));
          const round = Object.values(state.questions).filter((x) => x.taskId === t.id && x.kind === 'TestPlan' && !x.hidden).length;
          addFindings(t, r.context.open.map((id) => ({ text: `${id} ${labels[id] || ''}`.trim(), severity: 'medium' })), by, round);
          q.findingsAdded = true;
        }
      } else {
        const text = str(it.answer, 4000).trim();
        Object.assign(q, { status: 'answered', decision: 'answer', comment: text || null, chosenOption: null, answer: text || `Closed by ${by} without an answer`, answerContext: { decision: 'answer', ...(text ? { comment: text } : {}) }, attachments: [], dismissed: !text, later: null, answeredAt: now(), answeredBy: by });
      }
      // the agent knows its own answer; another asker (e.g. waiting with board_wait) still receives it
      const own = !q.askerPid || q.askerPid === pid || (a.pids || []).map(Number).includes(Number(q.askerPid));
      q.delivered = !!own; q.deliveredAt = own ? now() : null;
      dropLaterNotice(state, q.id);
      out.push({ id: q.id, answer: q.answer });
    }
    if (!out.length) throw new Error('items is required: [{id, answer} or {id, passed}]');
    return { closed: out };
  },

  /** Reopen an answered question (the user changed their mind). */
  reopen(state, a) {
    const q = state.questions[resolveQid(state, a.id)];
    Object.assign(q, { status: 'open', decision: null, comment: null, chosenOption: null, answer: null, answerContext: null, attachments: [], dismissed: false, later: null, answeredAt: null, delivered: false, deliveredAt: null, answeredBy: null });
    return qBrief(q);
  },

  /** The user parks an open question in the Later tab. The asking agent is told once not to wait for it. */
  later(state, a) {
    const q = state.questions[resolveQid(state, a.id)];
    if (q.status !== 'open') throw new Error(`${q.id} is already answered`);
    if (q.later) return { ...qBrief(q), __noChange: true };
    q.later = now();
    const text = `The user parked ${q.id}${q.externalId ? ` [${q.externalId}]` : ''} "${String(q.question).replace(/\s+/g, ' ').slice(0, 120)}" for later. Do not wait for it: continue with other work, or end your turn if nothing else is left. An answer reaches you automatically if the user gives one later.`;
    pushMessage(state, { kind: 'later', project: q.project, to: q.askedBy, taskId: q.taskId || null, qid: q.id, text });
    return qBrief(q);
  },

  /** Move a parked question back to the inbox (the agent is not told; an answer arrives as usual). */
  unlater(state, a) {
    const q = state.questions[resolveQid(state, a.id)];
    if (!q.later) return { ...qBrief(q), __noChange: true };
    q.later = null;
    dropLaterNotice(state, q.id);
    return qBrief(q);
  },

  /** Does this project have work on the board? (used by the question nudge) */
  projectActive(state, a) {
    const tasks = Object.values(state.tasks).filter((t) => t.project === a.project && !t.archived);
    return { active: tasks.some((t) => t.status !== 'done'), tasks: tasks.length };
  },

  dismiss(state, a) {
    const q = state.questions[resolveQid(state, a.id)];
    Object.assign(q, { status: 'answered', decision: 'dismissed', answer: 'DISMISSED by the user without an answer. Decide yourself or ask in the chat.', dismissed: true, later: null, answeredAt: now(), delivered: false });
    dropLaterNotice(state, q.id);
    return qBrief(q);
  },

  hideQuestion(state, a) {
    const q = state.questions[resolveQid(state, a.id)];
    q.hidden = true;
    dropLaterNotice(state, q.id);
    return qBrief(q);
  },

  getQuestion(state, a) {
    return qBrief(state.questions[resolveQid(state, a.id)]);
  },

  /** One-time fixes when a board starts: cards finished before 1.13 get their checklist ticked. */
  cleanup(state) {
    if (state.checklistTicked) return { __noChange: true };
    state.checklistTicked = true;
    for (const t of Object.values(state.tasks)) if (t.status === 'done' && checklistItems(t.description).some((x) => !x.done)) tickOnFinish(t, null);
    return { ok: true };
  },

  /** Tick or untick one checklist item by hand (from the board). */
  toggleCheck(state, a) {
    const t = state.tasks[resolveId(state, a.id)];
    const items = checklistItems(t.description);
    const i = Number(a.index);
    if (!items[i]) throw new Error('No such checklist item');
    t.description = setChecks(t.description, [i], a.done != null ? !!a.done : !items[i].done);
    t.updatedAt = now();
    return brief(t);
  },

  // ---- board_wait: agents waiting for answers without using tokens ----

  /** Answered, undelivered questions for a session (same matching as takeAnswers, read-only). */
  pendingFor(state, a) {
    const pids = new Set((a.pids || []).map(Number).filter(Boolean));
    const dead = new Set((a.deadPids || []).map(Number));
    let answered = 0;
    let open = 0;
    for (const q of Object.values(state.questions)) {
      if (q.hidden) continue;
      const sameProject = a.project && q.project === a.project;
      const mine = q.askerPid && pids.size ? (pids.has(q.askerPid) || (dead.has(q.askerPid) && sameProject)) : sameProject;
      if (!mine) continue;
      if (q.status === 'answered' && !q.delivered) answered++;
      else if (q.status === 'open' && !q.later) open++; // parked questions are not waited for
    }
    const messages = (state.messages || []).filter((m) => !m.delivered && reachesCaller(state, m, a)).length + (a.withNotes ? notesFor(state, a).length : 0);
    return { answered, open, messages };
  },

  waitStart(state, a) {
    state.waiters = state.waiters || {};
    state.waiters[a.id] = { id: a.id, pid: Number(a.pid) || null, askerPid: Number(a.askerPid) || null, project: a.project, askedBy: str(a.askedBy, 80) || null, since: now(), until: a.until || null };
    return { ok: true };
  },

  waitEnd(state, a) {
    if (!state.waiters || !state.waiters[a.id]) return { __noChange: true };
    delete state.waiters[a.id];
    return { ok: true };
  },

  /** A client ended a board_wait early. Two early cuts in a row disable waiting for that client. */
  waitCut(state, a) {
    state.waitSupport = state.waitSupport || {};
    const w = state.waitSupport[a.client] || { cuts: 0 };
    w.cuts = (w.cuts || 0) + 1;
    w.lastCutAfterSec = Math.round(Number(a.afterMs || 0) / 1000);
    w.lastCutAt = now();
    if (w.cuts >= 2) w.disabled = true;
    state.waitSupport[a.client] = w;
    return { ...w };
  },

  /** A board_wait ran normally (answer or full timeout): the client supports waiting. */
  waitOk(state, a) {
    state.waitSupport = state.waitSupport || {};
    const w = state.waitSupport[a.client] || {};
    const longest = Math.max(w.longestSec || 0, Math.round(Number(a.afterMs || 0) / 1000));
    state.waitSupport[a.client] = { cuts: 0, disabled: false, longestSec: longest, lastOkAt: now() };
    return { ok: true };
  },

  waitReset(state, a) {
    state.waitSupport = state.waitSupport || {};
    if (a.client) delete state.waitSupport[a.client]; else state.waitSupport = {};
    return { ok: true };
  },

  waitSupportGet(state, a) {
    return (state.waitSupport || {})[a.client] || null;
  },

  markDelivered(state, a) {
    const q = state.questions[resolveQid(state, a.id)];
    deliver(state, q);
    // board_ask already told the agent the question is parked: the notice is not sent again
    for (const m of state.messages || []) if (m.kind === 'later' && m.qid === q.id && !m.delivered) { m.delivered = true; m.deliveredAt = now(); }
    return qBrief(q);
  },

  /** Hand answered-but-undelivered questions to the asking session (matched by Claude process id, else project). */
  takeAnswers(state, a) {
    const pids = new Set((a.pids || []).map(Number).filter(Boolean));
    const dead = new Set((a.deadPids || []).map(Number));
    const out = [];
    for (const q of Object.values(state.questions)) {
      if (q.status !== 'answered' || q.delivered) continue;
      const sameProject = a.project && q.project === a.project;
      // the asking session matches by process id; if that process is gone (restart, --continue), any session of the project takes it
      const mine = q.askerPid && pids.size ? (pids.has(q.askerPid) || (dead.has(q.askerPid) && sameProject)) : sameProject;
      if (!mine) continue;
      deliver(state, q);
      out.push(qBrief(q));
    }
    const msgs = [];
    for (const m of state.messages || []) {
      if (m.delivered || !reachesCaller(state, m, a)) continue;
      m.delivered = true; m.deliveredAt = now();
      msgs.push({ id: m.id, kind: m.kind, text: messageText(m) });
    }
    // notes only at natural points (end of a turn, the user's next prompt, board_wait), never mid-step
    if (a.withNotes) {
      for (const n of notesFor(state, a)) {
        const busy = Object.values(state.tasks).find((t) => t.project === n.project && t.status === 'in_progress' && (t.work || []).some((w) => w.pid && pids.has(w.pid)));
        Object.assign(n, { status: 'received', receivedAt: now(), receivedBy: str(a.agentType || (busy && workerName(busy)), 80) || null });
        msgs.push({ id: n.id, kind: 'note', text: noteText(n) });
      }
    }
    return { answers: out, messages: msgs };
  },

  // ---- notes: the user leaves a note for a project; an agent takes it at a natural point ----

  addNote(state, a) {
    if (!state.projects[a.project]) throw new Error('Project not found on the board');
    const files = cleanAttachments(a.attachments);
    const text = str(a.text, 4000).trim();
    if (!text && !files.length) throw new Error('note text is required');
    state.notes = state.notes && typeof state.notes === 'object' ? state.notes : {};
    state.nextNid = state.nextNid || 1;
    const id = `N-${state.nextNid++}`;
    const taskId = a.taskId ? resolveId(state, a.taskId) : null;
    state.notes[id] = { id, project: a.project, text: text || 'See the attached files.', to: str(a.to, 80).trim() || null, taskId, attachments: files, createdAt: now(), status: 'open', receivedBy: null, receivedAt: null, hidden: false };
    return { ...state.notes[id] };
  },

  editNote(state, a) {
    const n = (state.notes || {})[String(a.id || '').toUpperCase()];
    if (!n || n.hidden) throw new Error(`Note ${a.id} not found`);
    if (n.status !== 'open') throw new Error(`${n.id} was already received by ${n.receivedBy || 'an agent'}`);
    const text = str(a.text, 4000).trim();
    if (!text) throw new Error('note text is required');
    n.text = text;
    return { ...n };
  },

  hideNote(state, a) {
    const n = (state.notes || {})[String(a.id || '').toUpperCase()];
    if (!n) throw new Error(`Note ${a.id} not found`);
    if (n.hidden) return { __noChange: true };
    n.hidden = true;
    return { id: n.id, hidden: true };
  },

  /** 1.21: the user sets who should do a card (board UI only). Empty list hands it back to the agents. */
  assign(state, a) {
    const t = state.tasks[resolveId(state, a.id)];
    const before = JSON.stringify([t.assignee, t.assignees || null, t.assignedBy || null]);
    setAssignees(t, a.assignees);
    if (JSON.stringify([t.assignee, t.assignees || null, t.assignedBy || null]) === before) return { __noChange: true, ...brief(t) };
    t.updatedAt = now();
    return brief(t);
  },

  add(state, a) {
    return brief(createTask(state, a));
  },

  plan(state, a) {
    const out = [];
    const parentId = a.parentId ? resolveId(state, a.parentId) : null;
    planNodes(state, a.tasks, { project: a.project, projectName: a.projectName, source: a.source || 'agent' }, parentId, out);
    const approval = out.length >= 2 ? askPlan(state, a, parentId ? state.tasks[parentId].project : a.project, out) : null;
    return { created: out, ...(approval ? { approval } : {}) };
  },

  split(state, a) {
    const id = resolveId(state, a.id);
    if (!Array.isArray(a.subtasks) || !a.subtasks.length) throw new Error('subtasks must be a non-empty array');
    const out = [];
    planNodes(state, a.subtasks, { project: state.tasks[id].project, source: a.source || 'agent' }, id, out);
    const approval = askPlan(state, a, state.tasks[id].project, out, id);
    return { parent: id, created: out, ...(approval ? { approval } : {}) };
  },

  /** 1.21: per-project switches set on the board: approvePlans (default off), reviewGate (default on). */
  setProjectOption(state, a) {
    const v = state.projects[a.project];
    if (!v) throw new Error('Project not found on the board');
    if (!['approvePlans', 'reviewGate'].includes(a.key)) throw new Error(`Unknown option ${a.key}`);
    v[a.key] = !!a.value;
    return { [a.key]: v[a.key] };
  },

  /** 1.21: the user creates cards from a workflow template (parent + steps, each assigned and waiting for the one before). */
  addTemplate(state, a) {
    const title = str(a.title, 300).trim();
    if (!title) throw new Error('title is required');
    const steps = (Array.isArray(a.steps) ? a.steps : []).filter((x) => x && str(x.title, 200).trim()).slice(0, 12);
    if (!steps.length) throw new Error('the template has no steps');
    const parent = createTask(state, { project: a.project, projectName: a.projectName, title, description: str(a.description), source: 'ui' });
    const out = [brief(parent)]; let prev = null;
    for (const st of steps) {
      const t = createTask(state, { project: a.project, title: `${str(st.title, 200).trim()}: ${title}`.slice(0, 300), description: str(st.description), parentId: parent.id, source: 'ui', dependsOn: prev ? [prev] : undefined });
      if (st.agent && str(st.agent, 80).trim()) setAssignees(t, [st.agent]);
      out.push(brief(t)); prev = t.id;
    }
    return { created: out };
  },

  /** 1.21: a release groups finished cards under a version (drafts of changelog and test plan are built in the UI). */
  addRelease(state, a) {
    const version = str(a.version, 40).trim();
    if (!version) throw new Error('version is required');
    if (!state.projects[a.project]) throw new Error('Project not found on the board');
    state.releases = Array.isArray(state.releases) ? state.releases : [];
    if (state.releases.some((r) => r.project === a.project && r.version === version)) throw new Error(`Release ${version} already exists`);
    const ids = (a.ids || []).map((i) => resolveId(state, i)).filter((id) => state.tasks[id].project === a.project && state.tasks[id].status === 'done');
    if (!ids.length) throw new Error('pick at least one finished card');
    for (const id of ids) state.tasks[id].release = version;
    const r = { id: `R-${state.releases.length + 1}-${Date.now().toString(36)}`, project: a.project, version, cards: ids, at: now() };
    state.releases.push(r);
    return r;
  },

  removeRelease(state, a) {
    const r = (state.releases || []).find((x) => x.id === a.id);
    if (!r) throw new Error('Release not found');
    for (const id of r.cards) if (state.tasks[id] && state.tasks[id].release === r.version) delete state.tasks[id].release;
    state.releases = state.releases.filter((x) => x !== r);
    return { removed: r.id };
  },

  /** Leader: a git commit after the card's first edit touched its files. */
  markCommitted(state, a) {
    const t = state.tasks[resolveId(state, a.id)];
    if (t.committed && t.committed.hash === a.hash) return { __noChange: true };
    t.committed = { hash: str(a.hash, 64), at: str(a.at, 40) || now() };
    return { id: t.id };
  },

  update(state, a) {
    const t = state.tasks[resolveId(state, a.id)];
    if (a.title != null) t.title = str(a.title, 300).trim() || t.title;
    if (a.description != null) t.description = str(a.description);
    let assignKept = false;
    if (a.assignee !== undefined) {
      if (a.agentPid || a.session) assignKept = !agentAssign(t, a.assignee) && nameKey(a.assignee) !== nameKey(t.assignee);
      else setAssignees(t, str(a.assignee, 80).trim() ? [a.assignee] : []);
    }
    if (a.note !== undefined) t.note = str(a.note, 1000) || null;
    if (a.check != null || a.uncheck != null) {
      const items = checklistItems(t.description);
      if (a.check != null) t.description = setChecks(t.description, matchItems(items, a.check), true);
      if (a.uncheck != null) t.description = setChecks(t.description, matchItems(items, a.uncheck), false);
    }
    if (a.spec !== undefined) { const v = cleanSpec(a.spec, t.project); if (v) t.spec = v; else delete t.spec; }
    if (a.dependsOn !== undefined) { const d = cleanDeps(state, t, a.dependsOn); if (d) t.dependsOn = d; else delete t.dependsOn; }
    if (a.budget !== undefined) {
      const b = Math.round(Number(a.budget) || 0);
      if (b > 0) { t.budget = b; if (!((t.usage || {}).tokens >= b)) t.budgetWarned = false; } else { delete t.budget; delete t.budgetWarned; }
    }
    let addedFindings = [];
    if (a.findings != null) addedFindings = addFindings(t, a.findings, a.by || (a.agentPid ? 'agent' : 'user'), reviewRound(t));
    if (a.fixed != null) setFixed(t, a.fixed, a.by || (a.agentPid ? workerName(t) : 'user'), true);
    let gate = null;
    if (a.status != null) {
      const ns = normStatus(a.status);
      if (ns === 'review' && t.status !== 'review' && (a.agentPid || a.session) && projOpt(state, t.project, 'reviewGate', true)) { const miss = gateMissing(t); if (miss.length) gate = miss; }
      if (!gate) setStatus(t, ns, who(a), a.unchecked);
    }
    t.updatedAt = now();
    const ck = checklistItems(t.description);
    // test plans already sent for this card, so the next plan is named by its own round (not by review reworks)
    const testRounds = Object.values(state.questions || {}).filter((q) => q.taskId === t.id && q.kind === 'TestPlan' && !q.hidden).length;
    return { ...brief(t), project: t.project, reworks: (t.reworks || []).length, testRounds, addedFindings, ...(assignKept ? { assignKept: true } : {}), ...(gate ? { gate } : {}), openFindings: (t.findings || []).filter((f) => !f.fixed).length, checklist: ck.length ? { done: ck.filter((x) => x.done).length, total: ck.length } : undefined };
  },

  start(state, a) {
    const t = state.tasks[resolveId(state, a.id)];
    return startCard(state, t, a);
  },

  finish(state, a) {
    const t = state.tasks[resolveId(state, a.id)];
    const me = str(a.assignee, 80).trim() || workerName(t); // who finishes: read before the work period closes
    if (a.note !== undefined) t.note = str(a.note, 1000) || null;
    setStatus(t, 'done', who(a), a.unchecked);
    const ck = checklistItems(t.description);
    const out = { ...brief(t), project: t.project, reworks: (t.reworks || []).length, checklist: ck.length ? { done: ck.filter((x) => x.done).length, total: ck.length } : undefined };
    if (a.next) {
      // the next card to do in this project: board order (by number), no open dependencies, mine or unassigned first
      const n = (x) => Number(String(x.id).slice(2)) || 0;
      const cands = Object.values(state.tasks).filter((x) => x.project === t.project && x.status === 'todo' && !x.archived && !x.planned && !childrenOf(state, x.id).length && !openDeps(state, x).length).sort((x, y) => n(x) - n(y));
      // cards the user (or an agent) gave to this agent first, then unassigned ones; never other names' or the user's
      const next = cands.find((x) => fitsWorker(x, me) === 2) || cands.find((x) => fitsWorker(x, me) === 1) || null;
      out.next = next ? startCard(state, next, { ...a, assignee: me || undefined, note: undefined }) : null;
    }
    return out;
  },

  block(state, a) {
    const t = state.tasks[resolveId(state, a.id)];
    t.note = str(a.reason, 1000) || t.note;
    setStatus(t, 'blocked', who(a));
    return brief(t);
  },

  archive(state, a) {
    const ids = (a.ids || []).map((i) => resolveId(state, i));
    for (const id of ids) {
      state.tasks[id].archived = true;
      state.tasks[id].updatedAt = now();
      // archiving a parent archives its finished children too
      for (const k of childrenOf(state, id)) if (k.status === 'done') k.archived = true;
    }
    return { archived: ids };
  },

  unarchive(state, a) {
    const ids = (a.ids || []).map((i) => resolveId(state, i));
    for (const id of ids) { state.tasks[id].archived = false; state.tasks[id].updatedAt = now(); }
    return { restored: ids };
  },

  remove(state, a) {
    const id = resolveId(state, a.id);
    const kill = (tid) => { for (const k of childrenOf(state, tid)) kill(k.id); delete state.tasks[tid]; };
    kill(id);
    return { removed: id };
  },

  /**
   * Removes a project from the board: its cards (archived ones too), questions and waiting agents.
   * Only the board data is deleted, never files. `confirm` must repeat the project path, so a stray call can't remove anything.
   */
  removeProject(state, a) {
    const p = a.project;
    if (!p || !state.projects[p]) throw new Error('Project not found on the board');
    if (a.confirm !== p) throw new Error('Removing a project needs a confirmation');
    const ids = Object.values(state.tasks).filter((t) => t.project === p).map((t) => t.id);
    for (const id of ids) delete state.tasks[id];
    const qids = Object.values(state.questions || {}).filter((q) => q.project === p).map((q) => q.id);
    for (const id of qids) delete state.questions[id];
    for (const [k, w] of Object.entries(state.waiters || {})) if (w.project === p) delete state.waiters[k];
    for (const [k, n] of Object.entries(state.notes || {})) if (n.project === p) delete state.notes[k];
    const name = state.projects[p].name;
    delete state.projects[p];
    return { removed: p, name, tasks: ids.length, questions: qids.length };
  },

  /** Hook: files an agent edited while a card was in progress (matched by process id, else the only card in progress). */
  touchFiles(state, a) {
    const cards = traceCards(state, a);
    if (!cards.length) return { __noChange: true, cards: [] };
    // edits in a linked worktree of the project (one per agent in runners such as Orca): paths are relative to it
    const root = a.root && a.root !== a.project && worktreeMain(a.root) === a.project ? String(a.root) : null;
    for (const t of cards) {
      t.files = Array.isArray(t.files) ? t.files : [];
      for (const f of (a.files || []).slice(0, 20)) {
        const rel = relPath(root || a.project, f.path);
        if (!rel) continue;
        const i = t.files.findIndex((x) => x.path === rel);
        if (i >= 0) t.files.splice(i, 1);
        const entry = { path: rel, at: now(), hash: str(f.hash, 64) || null };
        if (root) entry.root = root;
        t.files.push(entry);
      }
      if (t.files.length > 200) t.files.splice(0, t.files.length - 200);
      if (!root) checkConflicts(state, t, (a.files || []).slice(0, 20).map((f) => relPath(a.project, f.path)).filter(Boolean));
    }
    return { cards: cards.map((t) => t.id) };
  },

  /** Leader: the card's changed files worked out from git (any tool or runner), and the snapshot taken when its work began. */
  gitSync(state, a) {
    const t = state.tasks[resolveId(state, a.id)];
    let changed = false;
    if (a.base !== undefined) { if (a.base) t.gitBase = { at: now(), head: a.base.head || null, dirty: a.base.dirty || {} }; else delete t.gitBase; changed = true; }
    if (Array.isArray(a.files) && a.files.length) {
      t.files = Array.isArray(t.files) ? t.files : [];
      for (const f of a.files.slice(0, 200)) {
        const rel = relPath(t.project, f.path);
        if (!rel) continue;
        const hash = str(f.hash, 64) || null;
        const i = t.files.findIndex((x) => x.path === rel && !x.root);
        if (i >= 0 && t.files[i].hash === hash) continue;
        if (i >= 0) t.files.splice(i, 1);
        t.files.push({ path: rel, at: now(), hash });
        changed = true;
      }
      if (t.files.length > 200) t.files.splice(0, t.files.length - 200);
    }
    return changed ? { id: t.id } : { __noChange: true };
  },

  /** Hook: the last test run of the card in progress. */
  testResult(state, a) {
    const cards = traceCards(state, a);
    if (!cards.length) return { __noChange: true, cards: [] };
    for (const t of cards) t.tests = { ok: !!a.ok, cmd: str(a.cmd, 120), summary: str(a.summary, 120) || null, at: now() };
    return { cards: cards.map((t) => t.id) };
  },

  /** User or agent ticks a finding as fixed (or not). */
  toggleFinding(state, a) {
    const t = state.tasks[resolveId(state, a.id)];
    const hit = setFixed(t, [a.finding], a.by || 'user', a.fixed !== false);
    if (!hit.length) throw new Error(`Finding ${a.finding} not found on ${t.id}`);
    t.updatedAt = now();
    return { id: t.id, finding: hit[0], fixed: a.fixed !== false };
  },

  /** Read-only: what a reviewer needs in one go. */
  reviewInfo(state, a) {
    const t = state.tasks[resolveId(state, a.id)];
    const ck = checklistItems(t.description);
    return { ...brief(t), spec: t.spec || null, checklist: ck.map((x, i) => ({ n: i + 1, done: x.done, text: x.text })), findings: (t.findings || []).filter((f) => !f.fixed), changed: changedSinceReview(t), round: (t.reviews || []).length, tests: t.tests || null,
      scope: scopeChanges(state, t).map((q) => ({ id: q.id, question: q.question, answer: q.answer })), waitsFor: openDeps(state, t) };
  },

  /** Read-only: the project's decision log as Markdown. */
  releaseDraft(state, a) {
    const r = (state.releases || []).find((x) => x.id === a.id);
    if (!r) throw new Error('Release not found');
    return { markdown: releaseMarkdown(state, r), version: r.version, project: r.project };
  },

  decisions(state, a) {
    if (!state.projects[a.project]) throw new Error('Project not found on the board');
    return { markdown: decisionsMarkdown(state, a.project) };
  },

  /** The user sends a short message to an agent; it arrives with the agent's next step. */
  sendMessage(state, a) {
    if (!state.projects[a.project]) throw new Error('Project not found on the board');
    const chat = a.kind === 'chat' && a.session;
    const text = str(a.text, chat ? 4000 : 500).trim();
    if (!text) throw new Error('message text is required');
    const taskId = a.taskId ? resolveId(state, a.taskId) : null;
    return pushMessage(state, { kind: chat ? 'chat' : 'message', project: a.project, to: a.to, taskId, text, ...(chat ? { session: a.session, pid: a.pid } : {}) });
  },

  /** Pause an agent: it finishes its current step and waits in board_wait until resumed. */
  pause(state, a) {
    if (!state.projects[a.project] || !a.agent) throw new Error('project and agent are required');
    state.pauses = state.pauses || {};
    const key = `${a.project}|${String(a.agent).toLowerCase()}`;
    if (state.pauses[key]) return { __noChange: true, paused: true };
    state.pauses[key] = { project: a.project, agent: str(a.agent, 80), at: now() };
    pushMessage(state, { kind: 'pause', project: a.project, to: a.agent, text: `The user paused you (${a.agent}) on the taskboard. Finish the current step, then call board_wait and do nothing else until it returns.` });
    return { paused: true };
  },

  resume(state, a) {
    state.pauses = state.pauses || {};
    const key = `${a.project}|${String(a.agent || '').toLowerCase()}`;
    if (!state.pauses[key]) return { __noChange: true, paused: false };
    delete state.pauses[key];
    // a pause notice that never arrived is no longer needed
    state.messages = (state.messages || []).filter((m) => !(m.kind === 'pause' && !m.delivered && m.project === a.project && String(m.to || '').toLowerCase() === String(a.agent || '').toLowerCase()));
    return { paused: false };
  },

  /** Read-only: is the calling session paused (for board_wait)? */
  pauseState(state, a) {
    for (const p of Object.values(state.pauses || {})) {
      if (reachesCaller(state, { project: p.project, to: p.agent }, { ...a, agentType: null })) return { paused: true, agent: p.agent };
    }
    return { paused: false };
  },

  /** Budget warning or other notice from the board server itself. */
  notice(state, a) {
    return pushMessage(state, { kind: a.kind || 'budget', project: a.project, to: a.to, taskId: a.taskId || null, text: a.text });
  },

  /**
   * Called by the board server when token usage changed: warn once per card at 100 % of its budget,
   * and once per day per project at 100 % of the project's daily budget. Warnings go to the agents as messages.
   */
  budgetCheck(state, a) {
    let changed = false;
    for (const c of a.cards || []) {
      const t = state.tasks[c.id];
      if (!t || !t.budget) continue;
      if (c.tokens >= t.budget && !t.budgetWarned && t.status !== 'done') {
        t.budgetWarned = true; changed = true;
        pushMessage(state, { kind: 'budget', project: t.project, to: workerName(t), taskId: t.id, text: `Token budget for ${t.id} reached (${Math.round(c.tokens / 1000)}k of ${Math.round(t.budget / 1000)}k). Finish the current step and ask the user before you continue.` });
      }
    }
    for (const p of a.projects || []) {
      const v = state.projects[p.project];
      if (!v || !v.budgetDaily || p.tokens < v.budgetDaily || v.budgetWarnedDay === a.day) continue;
      v.budgetWarnedDay = a.day; changed = true;
      const agents = [...new Set(Object.values(state.tasks).filter((t) => t.project === p.project && t.status === 'in_progress' && workerName(t)).map((t) => workerName(t)))];
      for (const to of agents.length ? agents : [null]) pushMessage(state, { kind: 'budget', project: p.project, to, text: `Daily token budget for ${v.name} reached (${Math.round(p.tokens / 1000)}k of ${Math.round(v.budgetDaily / 1000)}k). Finish the current step and ask the user before you continue.` });
    }
    return changed ? { warned: true } : { __noChange: true };
  },

  setProjectBudget(state, a) {
    if (!state.projects[a.project]) throw new Error('Project not found on the board');
    const b = Math.round(Number(a.budgetDaily) || 0);
    if (b > 0) state.projects[a.project].budgetDaily = b; else delete state.projects[a.project].budgetDaily;
    return { budgetDaily: state.projects[a.project].budgetDaily || null };
  },

  list(state, a) {
    let tasks = Object.values(state.tasks);
    if (a.project && !a.allProjects) tasks = tasks.filter((t) => t.project === a.project);
    if (!a.includeArchived) tasks = tasks.filter((t) => !t.archived);
    if (!a.includeFinished) tasks = tasks.filter((t) => t.status !== 'done');
    return {
      project: a.allProjects ? null : (state.projects[a.project] || {}).name || a.project,
      tasks: tasks.map((t) => ({
        id: t.id, title: t.title, status: t.status, assignee: t.assignee, parentId: t.parentId, assignees: lockedByUser(t) ? t.assignees : undefined,
        description: t.description || undefined, note: t.note || undefined, reworks: t.reworks && t.reworks.length ? t.reworks.length : undefined,
        project: a.allProjects ? (state.projects[t.project] || {}).name : undefined,
      })),
    };
  },

  // ---- mirroring of Claude's own task tools (sent by the PostToolUse hook) ----

  mirrorTodos(state, a) {
    registerProject(state, a.project, a.projectName);
    const prefix = `todo:${a.session}:`;
    const seen = new Set();
    for (const td of a.todos || []) {
      const content = str(td.content, 300).trim();
      if (!content) continue;
      const key = prefix + content;
      seen.add(key);
      const status = normStatus(td.status, 'todo');
      const existing = findExternal(state, key);
      if (existing) {
        setStatus(existing, status, who(a));
        if (status === 'in_progress' && !existing.assignee && !lockedByUser(existing)) existing.assignee = a.assignee || null;
      } else {
        createTask(state, { project: a.project, title: content, status, assignee: status === 'in_progress' ? a.assignee : null, source: 'mirror', externalKey: key, agentPid: a.agentPid, session: a.session });
      }
    }
    // items that disappeared from the todo list and were never finished are dropped
    for (const t of Object.values(state.tasks)) {
      if (t.externalKey && t.externalKey.startsWith(prefix) && !seen.has(t.externalKey) && t.status !== 'done') delete state.tasks[t.id];
    }
    return { ok: true };
  },

  mirrorTaskCreate(state, a) {
    const key = `task:${a.session}:${a.extId || a.subject}`;
    const existing = findExternal(state, key);
    if (existing) return brief(existing);
    return brief(createTask(state, { project: a.project, projectName: a.projectName, title: a.subject, description: a.description, source: 'mirror', externalKey: key, agentPid: a.agentPid, session: a.session }));
  },

  mirrorTaskUpdate(state, a) {
    const key = `task:${a.session}:${a.extId}`;
    const t = findExternal(state, key);
    if (!t) return { ok: false };
    if (a.status === 'deleted') { delete state.tasks[t.id]; return { ok: true }; }
    if (a.subject) t.title = str(a.subject, 300);
    if (a.description) t.description = str(a.description);
    if (a.owner) agentAssign(t, a.owner);
    if (a.status) {
      const s = normStatus(a.status, t.status);
      if (s === 'in_progress' && !t.assignee && !lockedByUser(t)) t.assignee = a.assignee || null;
      setStatus(t, s, who(a));
    }
    t.updatedAt = now();
    return brief(t);
  },
};

const READ_ONLY = new Set(['releaseDraft', 'list', 'getQuestion', 'limitsGet', 'listQuestions', 'projectActive', 'pendingFor', 'waitSupportGet', 'pauseState', 'reviewInfo', 'decisions']);

function apply(state, op, args) {
  const fn = ops[op];
  if (!fn) throw new Error(`Unknown operation "${op}"`);
  if (!state.questions) { state.questions = {}; state.nextQid = 1; }
  const result = fn(state, args || {});
  const changed = !READ_ONLY.has(op) && !(result && result.__noChange);
  if (changed || op === 'cleanup') {
    const settled = settleAllDuplicates(state) + settlePlans(state);
    if (changed || settled) { rollup(state); state.rev++; }
    return { result, changed: changed || settled > 0 };
  }
  return { result, changed };
}

module.exports = { emptyState, apply, STATUSES, effectiveLimits, normOption, decisionsMarkdown, releaseMarkdown };
