'use strict';
/**
 * One BoardNode runs inside every Claude Code session (as part of the MCP server).
 * Exactly one node per machine wins the port and becomes the LEADER: it owns the
 * state, persists it and serves the web UI. All other nodes are FOLLOWERS and
 * forward operations to the leader. When the leader's session ends, the next
 * follower that notices takes over the port and reloads the state from disk.
 */
const fs = require('fs');
const http = require('http');
const path = require('path');
const os = require('os');
const { PORT, HOST, HOME, BOARD_FILE, APP_ID, worktreeMain } = require('./config');
const gitchanges = require('./gitchanges');
const attachments = require('./attachments');
const board = require('./board');
const a2ui = require('./a2ui');
const { UsageTracker } = require('./usage');
const { fetchPlanLimits } = require('./planlimits');
const { AvatarIndex } = require('./avatars');
const sessions = require('./sessions');
const { ChatHub } = require('./chat');
const { execFile } = require('child_process');
const API_POLL_MS = Number(process.env.TASKBOARD_LIMITS_POLL_MS || 150000);
const GIT_SYNC_MS = Number(process.env.TASKBOARD_GIT_SYNC_MS || 20000);
// operations that may move a card out of In progress: bring its git file list up to date first,
// so the review snapshot and "Since review" include files no hook saw
const GIT_PRESYNC = new Set(['update', 'finish', 'block', 'start', 'reviewInfo', 'mirrorTodos', 'mirrorTaskUpdate', 'archive']);

const UI_FILE = path.join(__dirname, '..', '..', 'ui', 'index.html');
const VERSION = (() => { try { return require('../../.claude-plugin/plugin.json').version; } catch { return '0.0.0'; } })();

function newer(a, b) {
  const pa = String(a || '0').split('.').map(Number);
  const pb = String(b || '0').split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
}
const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const ALLOWED_ORIGINS = new Set([`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`]);
// 1.23: chat ops only the board page may call (our own Origin required, so no local script can answer a permission prompt)
const BROWSER_OPS = new Set(['chatWatch', 'chatSend', 'chatRelease', 'chatPermit']);
// 1.23: chat ops the hooks call
const HOOK_OPS = new Set(['presenceEvent', 'chatHold', 'permAsk', 'permPoll']);
const PRESENCE_MS = 2000;

function log(...a) { process.stderr.write(`[taskboard ${process.pid}] ${a.join(' ')}\n`); }

function request(method, urlPath, body, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : Buffer.from(JSON.stringify(body));
    const req = http.request({
      host: HOST, port: PORT, method, path: urlPath, timeout: timeoutMs,
      headers: { 'content-type': 'application/json', 'x-taskboard': '1', ...(data ? { 'content-length': data.length } : {}) },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null'); } catch { /* ignore */ }
        resolve({ status: res.statusCode, json });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

class BoardNode {
  /** opts.keeper: this process only keeps the board alive after the last session ended. */
  constructor(opts = {}) {
    this.keeper = !!opts.keeper;
    this.lastActivity = Date.now();
    this.role = 'starting'; // leader | follower | conflict
    this.server = null;
    this.state = null;
    this.clients = new Set();
    this.saveTimer = null;
    this.watchTimer = null;
    this.conflict = null;
    this.usage = null;
    this.startedAt = Date.now();
    this.usageSummary = null;
    this.usageTimer = null;
  }

  get url() { return `http://localhost:${PORT}`; }

  async start() {
    await this.elect();
    this.watchTimer = setInterval(() => this.watch().catch(() => {}), 2000);
    this.watchTimer.unref();
  }

  async watch() {
    if (this.role === 'leader') return;
    const ok = await this.leaderAlive();
    if (!ok) await this.elect();
  }

  async leaderAlive() {
    try {
      const r = await request('GET', '/api/health', null, 1000);
      return r.status === 200 && r.json && r.json.app === APP_ID;
    } catch { return false; }
  }

  async leaderInfo() {
    try {
      const r = await request('GET', '/api/health', null, 1000);
      return r.status === 200 && r.json && r.json.app === APP_ID ? r.json : null;
    } catch { return null; }
  }

  async elect() {
    if (this.role === 'leader') return;
    let won = await this.tryListen();
    if (!won) {
      // a session with a newer plugin version takes the board over from an older leader
      const info = await this.leaderInfo();
      if (info && !this.keeper && (info.keeper || newer(VERSION, info.version))) {
        try {
          const r = await request('POST', '/api/handover', { version: VERSION }, 3000);
          if (r.status === 200) {
            log(`taking over the board from v${info.version || '?'} (pid ${info.pid})`);
            for (let i = 0; i < 20 && !won; i++) { await new Promise((res) => setTimeout(res, 150)); won = await this.tryListen(); }
          }
        } catch { /* old leaders don't support handover */ }
      }
    }
    if (won) { this.becomeLeader(); return; }
    if (await this.leaderAlive()) {
      if (this.role !== 'follower') log('following existing board at', this.url);
      this.role = 'follower';
      this.conflict = null;
    } else {
      this.role = 'conflict';
      this.conflict = `Port ${PORT} is used by another program. Set TASKBOARD_PORT to a free port.`;
    }
  }

  tryListen() {
    return new Promise((resolve) => {
      const srv = http.createServer((req, res) => this.handle(req, res).catch((e) => {
        log('request error', e.stack || e);
        if (!res.headersSent) res.writeHead(500);
        res.end();
      }));
      srv.once('error', () => resolve(false));
      srv.listen(PORT, HOST, () => { this.server = srv; resolve(true); });
    });
  }

  becomeLeader() {
    this.role = 'leader';
    this.conflict = null;
    this.state = this.load();
    this.state.waiters = {}; // runtime only
    log('leading board at', this.url);
    try { const { changed } = board.apply(this.state, 'cleanup', {}); if (changed) this.scheduleSave(); } catch (e) { log('cleanup failed', e.message); }
    this.updateAnswerMarker();
    this.updateApiPolling();
    this.avatars = new AvatarIndex();
    this.derived = { alive: {}, usage: {} };
    this.derivedSig = '';
    const scanLocal = () => {
      let changed = false;
      try { changed = this.avatars.refresh(Object.keys(this.state.projects || {})); } catch (e) { log('avatar scan failed', e.message); }
      if (this.refreshDerived() || changed) this.broadcast();
    };
    scanLocal();
    this.avatarTimer = setInterval(scanLocal, 15000);
    this.avatarTimer.unref();
    this.chat = new ChatHub(this);
    this.chat.setPresenceMarker(this.clients.size > 0);
    this.presenceTimer = setInterval(() => { if (this.clients.size) this.tickPresence(); }, PRESENCE_MS);
    this.presenceTimer.unref();
    this.gitTimer = setInterval(() => { this.syncGit(); try { this.checkCommitted(); } catch (e) { log('commit check failed', e.message); } }, GIT_SYNC_MS);
    this.gitTimer.unref();
    if (process.env.TASKBOARD_USAGE !== '0') {
      this.usage = new UsageTracker();
      const tick = () => this.refreshUsage().catch((e) => log('usage scan failed', e.message));
      setImmediate(tick);
      this.usageTimer = setInterval(tick, 15000);
      this.usageTimer.unref();
    }
  }

  /** Poll the usage endpoint only while the selected source includes it. */
  updateApiPolling() {
    const source = (this.state.limitsConfig && this.state.limitsConfig.source) || 'statusline';
    const want = source === 'api' || source === 'both';
    if (want && !this.apiTimer) {
      const tick = () => this.pollApi();
      setImmediate(tick);
      this.apiTimer = setInterval(tick, API_POLL_MS);
      this.apiTimer.unref();
    } else if (!want && this.apiTimer) {
      clearInterval(this.apiTimer);
      this.apiTimer = null;
    }
  }

  async pollApi() {
    if (this.apiPolling || this.role !== 'leader') return;
    this.apiPolling = true;
    try {
      const r = await fetchPlanLimits();
      this.applyLocal('limitsApiResult', { ok: true, ...r, at: Date.now() });
    } catch (e) {
      this.applyLocal('limitsApiResult', { ok: false, error: e.message, at: Date.now() });
    } finally {
      this.apiPolling = false;
    }
  }

  async refreshUsage() {
    await this.usage.scan();
    this.usageSummary = this.usage.summary();
    if (this.refreshDerived()) this.broadcast();
    this.checkBudgets();
    const payload = `event: usage\ndata: ${JSON.stringify(this.usageSummary)}\n\n`;
    for (const res of this.clients) res.write(payload);
  }

  load() {
    try {
      const raw = fs.readFileSync(BOARD_FILE, 'utf8');
      const s = JSON.parse(raw);
      if (s && s.tasks && s.projects) return s;
      throw new Error('invalid board file');
    } catch (e) {
      if (e.code !== 'ENOENT') {
        try { fs.copyFileSync(BOARD_FILE, `${BOARD_FILE}.corrupt-${Date.now()}`); } catch { /* ignore */ }
        log('could not read board file, starting empty:', e.message);
      }
      return board.emptyState();
    }
  }

  saveNow() {
    if (this.role !== 'leader' || !this.state) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    fs.mkdirSync(HOME, { recursive: true });
    const tmp = `${BOARD_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2));
    fs.renameSync(tmp, BOARD_FILE);
  }

  scheduleSave() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => { try { this.saveNow(); } catch (e) { log('save failed', e.message); } }, 150);
  }

  broadcast() {
    const payload = `event: state\ndata: ${JSON.stringify(this.publicState())}\n\n`;
    for (const res of this.clients) res.write(payload);
  }

  /** 1.23: agent presence goes out on its own event (it changes more often than the board). */
  tickPresence(force) {
    if (!this.chat) return;
    let changed = false;
    try { changed = this.chat.refresh(); } catch (e) { log('presence failed', e.message); }
    if (!changed && !force) return;
    const payload = `event: presence\ndata: ${this.chat.sig || '[]'}\n\n`;
    for (const res of this.clients) res.write(payload);
  }

  /** 1.23: chat and presence operations (runtime only, never in board.json). */
  chatOp(op, args) {
    const a = args || {};
    if (!this.chat) throw new Error('The chat runs on the board leader only');
    let r;
    if (op === 'presenceEvent') r = { ok: this.chat.event(a) };
    else if (op === 'chatHold') r = this.chat.holdPoll(a);
    else if (op === 'permAsk') r = this.chat.permAsk(a);
    else if (op === 'permPoll') r = this.chat.permPoll(a);
    else if (op === 'chatWatch') r = this.chat.watchOp(a);
    else if (op === 'chatSend') r = this.chat.send(a);
    else if (op === 'chatRelease') r = this.chat.release(a);
    else if (op === 'chatPermit') r = this.chat.permit(a);
    if (op !== 'permPoll' && !(op === 'chatHold' && r && r.go === 'wait' && !a.first)) setImmediate(() => this.tickPresence());
    return r;
  }

  /**
   * Per card: is the agent that has it in progress still running, and how many tokens were spent
   * on it (usage entries of its agent's session during its work periods; split evenly when one
   * session works on several cards at once). Local files only.
   */
  refreshDerived() {
    const map = sessions.readAll();
    const alive = {};
    const idx = new Map(); // session-id prefix → [{ id, from, to }]
    for (const t of Object.values(this.state.tasks)) {
      const work = Array.isArray(t.work) ? t.work : [];
      const open = work.length && !work[work.length - 1].to ? work[work.length - 1] : null;
      if (t.status === 'in_progress' && open && open.pid) alive[t.id] = sessions.alive(open.pid);
      for (const iv of work) {
        const keys = new Set();
        if (iv.session) keys.add(iv.session.slice(0, 8));
        if (iv.pid) for (const sid of map.byPid.get(iv.pid) || []) keys.add(sid.slice(0, 8));
        const from = Date.parse(iv.from); const to = iv.to ? Date.parse(iv.to) : Infinity;
        for (const k of keys) { if (!idx.has(k)) idx.set(k, []); idx.get(k).push({ id: t.id, from, to, n: work.indexOf(iv) }); }
      }
    }
    const usage = {};
    if (this.usage && idx.size) {
      for (const e of this.usage.entries) {
        const list = idx.get(String(e.session).slice(0, 8));
        if (!list) continue;
        const hits = list.filter((iv) => e.t >= iv.from && e.t <= iv.to);
        const ids = [...new Set(hits.map((iv) => iv.id))];
        for (const id of ids) {
          const u = usage[id] = usage[id] || { tokens: 0, cost: 0 };
          u.tokens += e.tokens / ids.length; u.cost += (e.cost || 0) / ids.length;
          const iv = hits.find((h) => h.id === id);
          u.periods = u.periods || {}; u.periods[iv.n] = (u.periods[iv.n] || 0) + e.tokens / ids.length;
        }
      }
      // parents also show what their subtasks used
      for (const [id, u] of Object.entries({ ...usage })) {
        let p = this.state.tasks[id] && this.state.tasks[id].parentId; let guard = 0;
        while (p && this.state.tasks[p] && guard++ < 20) {
          const pu = usage[p] = usage[p] || { tokens: 0, cost: 0, own: false };
          pu.subTokens = (pu.subTokens || 0) + u.tokens; pu.subCost = (pu.subCost || 0) + u.cost;
          p = this.state.tasks[p].parentId;
        }
      }
      for (const u of Object.values(usage)) { if (u.periods) for (const k of Object.keys(u.periods)) u.periods[k] = Math.round(u.periods[k]); u.tokens = Math.round(u.tokens); u.cost = Math.round(u.cost * 10000) / 10000; if (u.subTokens) { u.subTokens = Math.round(u.subTokens); u.subCost = Math.round(u.subCost * 10000) / 10000; } }
    }
    const sig = JSON.stringify([alive, usage]);
    if (sig === this.derivedSig) return false;
    this.derivedSig = sig;
    this.derived = { alive, usage };
    return true;
  }

  /** Token budgets: cards (tokens spent on the card) and projects (tokens today). Warnings go to the agents once. */
  checkBudgets() {
    if (!this.state || !this.derived) return;
    const cards = Object.values(this.state.tasks).filter((t) => t.budget && !t.budgetWarned && t.status !== 'done')
      .map((t) => ({ id: t.id, tokens: ((this.derived.usage[t.id] || {}).tokens || 0) + ((this.derived.usage[t.id] || {}).subTokens || 0) })).filter((c) => c.tokens > 0);
    const d = new Date(); const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const scopes = (this.usageSummary && this.usageSummary.scopes) || {};
    const projects = Object.entries(this.state.projects).filter(([, v]) => v.budgetDaily && v.budgetWarnedDay !== day)
      .map(([p]) => ({ project: p, tokens: ((scopes[p] || {}).today || {}).tokens || 0 }));
    if (!cards.length && !projects.length) return;
    try { this.applyLocal('budgetCheck', { cards, projects, day }); } catch (e) { log('budget check failed', e.message); }
  }

  /** Process ids of all agents on the board that still run (to tell restarted sessions from running ones). */
  livePids() {
    const pids = new Set();
    for (const t of Object.values(this.state.tasks)) for (const w of t.work || []) if (w.pid) pids.add(w.pid);
    return [...pids].filter((pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } });
  }

  /** Projects with a flag when their folder is gone (checked at most once a minute per project). */
  projectsView() {
    const out = {}; const now = Date.now(); this.dirCache = this.dirCache || new Map();
    for (const [p, v] of Object.entries(this.state.projects)) {
      let c = this.dirCache.get(p);
      if (!c || now - c.at > 60000) { let ok = true; try { ok = !path.isAbsolute(p) || fs.existsSync(p); } catch { ok = true; } c = { ok, at: now }; this.dirCache.set(p, c); }
      out[p] = c.ok ? v : { ...v, missing: true };
    }
    return out;
  }

  publicState() {
    const d = this.derived || { alive: {}, usage: {} };
    const tilde = (x) => String(x).replace(os.homedir(), '~');
    return { serverVersion: VERSION, server: { pid: process.pid, home: tilde(HOME), boardFile: tilde(BOARD_FILE), user: os.userInfo().username, startedAt: this.startedAt || null }, rev: this.state.rev, projects: this.projectsView(),
      tasks: Object.values(this.state.tasks).map(({ work, gitBase, ...t }) => ({ ...t, agentAlive: d.alive[t.id] ?? null, usage: d.usage[t.id] || null,
        work: Array.isArray(work) ? work.map((w, i) => ({ name: w.name || null, from: w.from, to: w.to, tokens: ((d.usage[t.id] || {}).periods || {})[i] || 0 })) : [] })), questions: Object.values(this.state.questions || {}).map((q) => ({ ...q, kind: a2ui.legacyKind(q), options: (q.options || []).map(board.normOption).filter(Boolean) })), limits: board.effectiveLimits(this.state), bridge: this.state.bridge || null,
      waiters: Object.values(this.state.waiters || {}).filter((w) => { try { process.kill(w.pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }),
      waitSupport: this.state.waitSupport || {},
      messages: (this.state.messages || []).slice(-60),
      notes: Object.values(this.state.notes || {}).filter((n) => !n.hidden).slice(-100),
      pauses: Object.values(this.state.pauses || {}),
      avatars: this.avatars ? this.avatars.view : { global: {}, byProject: {} },
      releases: this.state.releases || [],
      templates: this.templates(),
      limitsSources: {
        source: (this.state.limitsConfig && this.state.limitsConfig.source) || 'statusline',
        statusline: ((this.state.limitsBySource || {}).statusline || this.state.limits || {}).updatedAt || null,
        api: ((this.state.limitsBySource || {}).api || {}).updatedAt || null,
        apiStatus: (this.state.limitsStatus || {}).api || null,
      } };
  }

  /** Process ids of askers with undelivered answers whose Claude process no longer exists. */
  deadAskerPids() {
    const pids = new Set(Object.values(this.state.questions || {}).filter((q) => q.status === 'answered' && !q.delivered && q.askerPid).map((q) => q.askerPid));
    return [...pids].filter((pid) => {
      try { process.kill(pid, 0); return false; } catch (e) { return e.code !== 'EPERM'; }
    });
  }

  /** Marker file that exists only while answered questions wait for pickup; hooks test it before doing any work. */
  updateAnswerMarker() {
    if (!this.state) return;
    const marker = path.join(HOME, '.answers-ready');
    const waiting = Object.values(this.state.questions || {}).filter((q) => q.status === 'answered' && !q.delivered);
    const msgs = (this.state.messages || []).filter((m) => !m.delivered);
    try {
      if (waiting.length || msgs.length) {
        fs.mkdirSync(HOME, { recursive: true });
        fs.writeFileSync(marker, JSON.stringify([...waiting.map((q) => ({ id: q.id, pid: q.askerPid, project: q.project })), ...msgs.map((m) => ({ id: m.id, project: m.project }))]));
      } else if (fs.existsSync(marker)) fs.unlinkSync(marker);
    } catch (e) { log('answer marker failed', e.message); }
    // while a card is in progress, the trace hook (changed files, test runs) may do its work; otherwise it exits at once
    const work = path.join(HOME, '.work-active');
    const active = Object.values(this.state.tasks).filter((t) => t.status === 'in_progress' && !t.archived);
    try {
      if (active.length) { fs.mkdirSync(HOME, { recursive: true }); const body = JSON.stringify(active.map((t) => t.project).filter((v, i, a) => a.indexOf(v) === i)); if (this.workMarker !== body || !fs.existsSync(work)) { fs.writeFileSync(work, body); this.workMarker = body; } }
      else if (fs.existsSync(work)) { fs.unlinkSync(work); this.workMarker = null; }
    } catch (e) { log('work marker failed', e.message); }
  }

  applyLocal(op, args) {
    if (op === 'usage') return this.usageSummary || { hasData: false, pending: true };
    if (BROWSER_OPS.has(op) || HOOK_OPS.has(op)) return this.chatOp(op, args);
    // 1.23: Stop / UserPromptSubmit already call takeAnswers; they bring their presence event along
    if (op === 'takeAnswers' && args && args.presence) { try { if (this.chat && this.chat.event(args.presence)) setImmediate(() => this.tickPresence()); } catch {} args = { ...args }; delete args.presence; }
    if (op === 'takeAnswers' || op === 'pendingFor') args = { ...args, deadPids: this.deadAskerPids(), livePids: this.livePids() };
    if (op === 'pauseState') args = { ...args, livePids: this.livePids() };
    if (op === 'writeDecisions') return this.writeDecisions(args);
    if (op === 'writeRelease') return this.writeRelease(args);
    if (op === 'dropUpload') return this.dropUpload(args);
    // attachments: only files in the attachments folder of the answer's or note's own project
    if ((op === 'answer' || op === 'addNote') && args && args.attachments != null) {
      const q = op === 'answer' && (this.state.questions || {})[String(args.id || '').toUpperCase().replace(/^(\d+)$/, 'Q-$1')];
      const proj = op === 'answer' ? q && q.project : args.project;
      args = { ...args, attachments: attachments.check(proj, args.attachments) };
    }
    if (GIT_PRESYNC.has(op)) this.syncGit({ maxAgeMs: 2000 });
    const projectsBefore = Object.keys(this.state.projects || {}).length;
    const { result, changed } = board.apply(this.state, op, args);
    if (changed) this.updateAnswerMarker();
    if (changed && op !== 'gitSync') this.gitBases();
    if (changed && this.avatars && Object.keys(this.state.projects || {}).length !== projectsBefore) {
      try { this.avatars.refresh(Object.keys(this.state.projects)); } catch {} // a new project may bring its own agents
    }
    if (op === 'setLimitsSource') { clearInterval(this.apiTimer); this.apiTimer = null; this.updateApiPolling(); }
    if (changed) { this.scheduleSave(); if (this.derived) { try { this.refreshDerived(); } catch {} } this.broadcast(); }
    return result;
  }

  // ---------------------------------------------------------------- changed files from git

  /** Cards whose files git may fill in: in progress, not a parent (its children have their own), not a mirrored todo. */
  gitCards() {
    const tasks = Object.values(this.state.tasks);
    const parents = new Set(tasks.map((t) => t.parentId).filter(Boolean));
    return tasks.filter((t) => t.status === 'in_progress' && !t.archived && !parents.has(t.id) && t.source !== 'mirror');
  }

  /** Snapshot when a card's work begins; forget it once the card is finished (rework after that starts fresh). */
  gitBases() {
    if (!this.state) return;
    this.gitNoRepo = this.gitNoRepo || new Map();
    for (const t of this.gitCards()) {
      if (t.gitBase) continue;
      const miss = this.gitNoRepo.get(t.project);
      if (miss && Date.now() - miss < 60000) continue;
      const base = gitchanges.snapshot(t.project);
      if (!base) { this.gitNoRepo.set(t.project, Date.now()); continue; }
      this.applyLocal('gitSync', { id: t.id, base });
    }
    for (const t of Object.values(this.state.tasks)) if (t.gitBase && (t.status === 'done' || t.archived)) this.applyLocal('gitSync', { id: t.id, base: null });
  }

  /**
   * Adds the files git sees changed since the card's work began, whatever made the change. Only for the
   * single card in progress in a project: with several, git can't tell whose change it was (the hook can).
   */
  syncGit(opts = {}) {
    if (this.role !== 'leader' || !this.state) return;
    this.gitSyncedAt = this.gitSyncedAt || {};
    const cards = this.gitCards();
    const perProject = {};
    for (const t of cards) perProject[t.project] = (perProject[t.project] || 0) + 1;
    for (const t of cards) {
      if (!t.gitBase || perProject[t.project] !== 1) continue;
      if (opts.maxAgeMs && Date.now() - (this.gitSyncedAt[t.id] || 0) < opts.maxAgeMs) continue;
      this.gitSyncedAt[t.id] = Date.now();
      const files = gitchanges.changedSince(t.project, t.gitBase);
      if (files && files.length) { try { this.applyLocal('gitSync', { id: t.id, files }); } catch (e) { log('git sync failed', e.message); } }
    }
  }

  /** 1.21: workflow templates: built in, or ~/.claude/taskboard/templates.json ([{name, steps:[{title, agent}]}]). Read once. */
  templates() {
    if (this.tpl) return this.tpl;
    let own = null;
    try {
      const j = JSON.parse(fs.readFileSync(path.join(HOME, 'templates.json'), 'utf8'));
      if (Array.isArray(j)) own = j.filter((x) => x && x.name && Array.isArray(x.steps)).slice(0, 20).map((x) => ({ name: String(x.name).slice(0, 60), steps: x.steps.slice(0, 12).map((st) => ({ title: String((st && st.title) || '').slice(0, 200), agent: st && st.agent ? String(st.agent).slice(0, 80) : '', description: st && st.description ? String(st.description).slice(0, 2000) : '' })).filter((st) => st.title) })).filter((x) => x.steps.length);
    } catch { /* none or broken: the built-in ones */ }
    this.tpl = own && own.length ? own : [
      { name: 'Feature', steps: [{ title: 'Write the spec', agent: 'Anna' }, { title: 'UX review', agent: 'Kreta' }, { title: 'Build', agent: 'Bob' }, { title: 'Review', agent: 'Walter' }], builtIn: true },
      { name: 'Bug fix', steps: [{ title: 'Fix', agent: 'Bob' }, { title: 'Review', agent: 'Walter' }], builtIn: true },
    ];
    return this.tpl;
  }

  /** 1.21: writes a release draft to <project>/.taskboard/releases/<version>.md, only on click and never over a foreign file. */
  writeRelease(a) {
    const r = (this.state.releases || []).find((x) => x.id === (a && a.id));
    if (!r) throw new Error('Release not found');
    const { markdown } = board.apply(this.state, 'releaseDraft', { id: r.id }).result;
    let real; try { real = fs.realpathSync(r.project); } catch { throw new Error('The project folder was not found'); }
    const tb = path.join(real, '.taskboard'); const dir = path.join(tb, 'releases');
    for (const d of [tb, dir]) { try { const st = fs.lstatSync(d); if (st.isSymbolicLink() || !st.isDirectory()) throw new Error(`${path.basename(d)} in the project is not a plain folder`); } catch (e) { if (e.code !== 'ENOENT') throw e; fs.mkdirSync(d); } }
    try { fs.writeFileSync(path.join(tb, '.gitignore'), '# written by the taskboard: attachments stay out of git\n*\n', { flag: 'wx' }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
    const name = `${String(r.version).replace(/[^\w.-]+/g, '-').replace(/^[.-]+/, '') || 'release'}.md`;
    const file = path.join(dir, name);
    let st = null; try { st = fs.lstatSync(file); } catch { /* new file */ }
    if (st && (st.isSymbolicLink() || !fs.readFileSync(file, 'utf8').startsWith('<!-- taskboard release -->'))) throw new Error(`${name} already exists and was not written by the taskboard. Copy the Markdown instead.`);
    fs.writeFileSync(file, markdown + '\n');
    return { file: file.replace(os.homedir(), '~') };
  }

  /** 1.21: finished cards whose files a later git commit touched get "committed". A few cards per tick. */
  checkCommitted() {
    if (this.role !== 'leader' || !this.state) return;
    this.commitChecked = this.commitChecked || {};
    const since = Date.now() - 30 * 86400000;
    const cards = Object.values(this.state.tasks).filter((t) => t.status === 'done' && !t.committed && Array.isArray(t.files) && t.files.length && Date.parse(t.finishedAt || 0) > since)
      .filter((t) => Date.now() - (this.commitChecked[t.id] || 0) > 120000).slice(0, 5);
    for (const t of cards) {
      this.commitChecked[t.id] = Date.now();
      const first = Math.min(...t.files.map((f) => Date.parse(f.at) || Date.now()));
      const files = t.files.filter((f) => !f.root).slice(-20).map((f) => f.path);
      if (!files.length) continue;
      try {
        const out = require('child_process').execFileSync('git', ['-C', t.project, 'log', '-1', `--since=${Math.floor(first / 1000) - 60}`, '--format=%H %cI', '--', ...files], { encoding: 'utf8', timeout: 2500, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
        if (out) { const [hash, at] = out.split(' '); this.applyLocal('markCommitted', { id: t.id, hash, at }); }
      } catch { /* not a repository, or git is missing */ }
    }
  }

  /** Writes the project's decision log to DECISIONS.md in the project root, only on the user's click and never over a foreign file. */
  writeDecisions(a) {
    const p = a && a.project;
    if (!p || !this.state.projects[p]) throw new Error('Project not found on the board');
    if (!path.isAbsolute(p) || !fs.existsSync(p)) throw new Error('The project folder was not found');
    // another name is allowed: a plain .md file name in the project root, nothing else
    const name = a.name ? String(a.name).trim() : 'DECISIONS.md';
    if (!/^[\w.-]{1,80}\.md$/.test(name) || name.startsWith('.')) throw new Error('Use a plain file name ending in .md');
    const file = path.join(p, name);
    if (fs.existsSync(file) && !fs.readFileSync(file, 'utf8').startsWith('<!-- taskboard decisions -->')) { const e = new Error(`${name} already exists and was not written by the taskboard. Choose another name or copy the Markdown.`); e.foreign = true; throw e; }
    const { markdown } = board.apply(this.state, 'decisions', { project: p }).result;
    fs.writeFileSync(file, markdown + '\n');
    return { file: file.replace(os.homedir(), '~') };
  }

  /** A file the user attached (POST /api/upload): stored in the project, remembered so it can be removed before sending. */
  storeUpload(project, name, buf) {
    if (!project || !this.state.projects[project]) throw new Error('Project not found on the board');
    const f = attachments.store(project, name, buf);
    this.uploads = this.uploads || new Set();
    this.uploads.add(f.path);
    return f;
  }

  /** Remove an attachment before sending: only a file this server wrote and no answer or note refers to. */
  dropUpload(a) {
    const p = a && a.project;
    if (!p || !this.state.projects[p]) throw new Error('Project not found on the board');
    const f = attachments.resolve(p, a.path);
    if (!f || !(this.uploads && this.uploads.has(f.path))) return { removed: false };
    const used = [...Object.values(this.state.questions || {}), ...Object.values(this.state.notes || {})].some((x) => (x.attachments || []).some((y) => y.path === f.path));
    if (used) return { removed: false };
    try { fs.unlinkSync(f.path); } catch { return { removed: false }; }
    this.uploads.delete(f.path);
    return { removed: true };
  }

  /** GET /api/file: an attachment of a project on the board, inline, with no way to run scripts. */
  serveFile(res, project, rel) {
    const f = project && this.state.projects[project] ? attachments.resolve(project, rel) : null;
    if (!f) { res.writeHead(404); return res.end('not found'); }
    const text = /^text\/|json/.test(f.type);
    res.writeHead(200, {
      'content-type': text ? 'text/plain; charset=utf-8' : f.type, 'content-length': f.size, 'cache-control': 'private, max-age=3600',
      'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin', 'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      'content-disposition': `inline; filename="${f.name.replace(/"/g, '')}"`,
    });
    return fs.createReadStream(f.path).pipe(res);
  }

  /** The card's spec section, read from the project (GET /api/spec). */
  readSpec(t) {
    if (!t || !t.spec) return { error: 'This card has no spec link.' };
    const [rel, anchor] = t.spec.split('#');
    const root = path.resolve(t.project);
    const file = path.resolve(root, rel);
    if (!file.startsWith(root + path.sep)) return { error: 'The spec must be inside the project.' };
    if (!/\.(md|markdown|txt)$/i.test(file)) return { error: 'Only .md and .txt specs are shown.' };
    let text;
    try { const st = fs.statSync(file); if (st.size > 300000) return { error: 'The spec file is larger than 300 KB.' }; text = fs.readFileSync(file, 'utf8'); } catch { return { error: `Spec not found: ${rel}` }; }
    if (!anchor) return { file: rel, text };
    const slug = (x) => x.toLowerCase().trim().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, '-');
    const lines = text.split('\n'); let start = -1; let level = 0;
    for (let i = 0; i < lines.length; i++) {
      const m = /^(#{1,6})\s+(.*)$/.exec(lines[i]);
      if (!m) continue;
      if (start < 0 && (slug(m[2]) === slug(anchor) || m[2].trim().toLowerCase() === anchor.trim().toLowerCase())) { start = i; level = m[1].length; continue; }
      if (start >= 0 && m[1].length <= level) return { file: rel, anchor, text: lines.slice(start, i).join('\n') };
    }
    return start >= 0 ? { file: rel, anchor, text: lines.slice(start).join('\n') } : { file: rel, anchor, error: `Heading "${anchor}" not found in ${rel}` };
  }

  /** git diff against HEAD for one file of a card (GET /api/diff). Read-only, short timeout. */
  readDiff(t, file) {
    return new Promise((resolve) => {
      const entry = t && file ? [...(t.files || [])].reverse().find((f) => f.path === file) : null;
      if (!entry) return resolve({ error: 'This file is not part of the card.' });
      // a file an agent changed in its own worktree of the project: diff it there
      const root = entry.root && worktreeMain(entry.root) === path.resolve(t.project) ? path.resolve(entry.root) : path.resolve(t.project);
      const abs = path.resolve(root, file);
      if (!abs.startsWith(root + path.sep)) return resolve({ error: 'The file must be inside the project.' });
      const opts = { cwd: root, timeout: 3000, maxBuffer: 400000 };
      execFile('git', ['diff', 'HEAD', '--', file], opts, (err, out) => {
        if (err && /not a git repository/i.test(String(err.message))) return resolve({ error: 'The project is not a git repository.' });
        if (out && out.trim()) return resolve({ diff: out });
        execFile('git', ['status', '--porcelain', '--', file], opts, (e2, st) => {
          if (st && /^\?\?/.test(st)) {
            try { const body = fs.readFileSync(abs, 'utf8').slice(0, 400000); return resolve({ diff: `new file (not in git yet): ${file}\n` + body.split('\n').map((l) => `+${l}`).join('\n'), added: true }); } catch { return resolve({ error: 'The file can no longer be read.' }); }
          }
          resolve({ diff: '', note: fs.existsSync(abs) ? 'No changes against the last commit.' : 'The file was deleted.' });
        });
      });
    });
  }

  /** Run an operation: locally when leading, otherwise via the leader. */
  async op(op, args) {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (this.role !== 'leader' && this.role !== 'follower') await this.elect();
      if (this.role === 'conflict') throw new Error(this.conflict);
      if (this.role === 'leader') return this.applyLocal(op, args);
      try {
        const r = await request('POST', '/api/op', { op, args });
        if (r.status === 200) return r.json.result;
        if (r.json && r.json.error) throw Object.assign(new Error(r.json.error), { fromLeader: true });
        throw new Error(`leader answered HTTP ${r.status}`);
      } catch (e) {
        if (e.fromLeader) throw e;
        // leader vanished between calls — run an election and retry
        this.role = 'starting';
        await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
      }
    }
    throw new Error('Could not reach or become the board leader');
  }

  // ---------------------------------------------------------------- HTTP

  async handle(req, res) {
    if (!ALLOWED_HOSTS.has(req.headers.host || '')) { res.writeHead(403); return res.end('forbidden host'); }
    const url = new URL(req.url, this.url);

    if (req.method === 'GET' && url.pathname === '/api/health') {
      return this.json(res, 200, { app: APP_ID, pid: process.pid, rev: this.state.rev, version: VERSION, keeper: this.keeper });
    }
    if ((req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) || (req.method === 'POST' && url.pathname === '/api/op')) this.lastActivity = Date.now();
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      const html = fs.readFileSync(UI_FILE);
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY' });
      return res.end(html);
    }
    const av = req.method === 'GET' && /^\/api\/avatar\/([0-9a-f]{16})\.svg$/.exec(url.pathname);
    if (av) {
      const svg = this.avatars && this.avatars.read(av[1]);
      if (!svg) { res.writeHead(404); return res.end(); }
      // shown via <img>, where SVG scripts never run; the CSP blocks them when opened directly too
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox" });
      return res.end(svg);
    }
    if (req.method === 'GET' && url.pathname === '/api/state') return this.json(res, 200, this.publicState());
    if (req.method === 'GET' && url.pathname === '/api/usage') return this.json(res, 200, this.usageSummary || { hasData: false, pending: true });
    if (req.method === 'GET' && url.pathname === '/api/spec') return this.json(res, 200, this.readSpec(this.state.tasks[String(url.searchParams.get('task') || '').toUpperCase()]));
    if (req.method === 'GET' && url.pathname === '/api/diff') return this.json(res, 200, await this.readDiff(this.state.tasks[String(url.searchParams.get('task') || '').toUpperCase()], url.searchParams.get('file')));
    if (req.method === 'GET' && url.pathname === '/api/chat') {
      if (!this.chat) return this.json(res, 503, { error: 'not the leader' });
      try { return this.json(res, 200, this.chat.read(url.searchParams.get('session'), url.searchParams.get('after'))); } catch (e) { return this.json(res, 400, { error: e.message }); }
    }
    if (req.method === 'GET' && url.pathname === '/api/file') return this.serveFile(res, url.searchParams.get('project'), url.searchParams.get('rel'));
    if (req.method === 'POST' && url.pathname === '/api/upload') {
      // only the board page uploads: header and our own Origin are both required
      if (req.headers['x-taskboard'] !== '1' || !ALLOWED_ORIGINS.has(req.headers.origin || '')) return this.json(res, 403, { error: 'forbidden' });
      try {
        const buf = await readRaw(req, attachments.MAX_BYTES);
        return this.json(res, 200, { result: this.storeUpload(url.searchParams.get('project'), url.searchParams.get('name'), buf) });
      } catch (e) {
        return this.json(res, e.tooLarge ? 413 : 400, { error: e.message });
      }
    }
    if (req.method === 'GET' && url.pathname === '/api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(`retry: 1000\nevent: state\ndata: ${JSON.stringify(this.publicState())}\n\n`);
      if (this.usageSummary) res.write(`event: usage\ndata: ${JSON.stringify(this.usageSummary)}\n\n`);
      this.clients.add(res);
      if (this.chat) { this.chat.setPresenceMarker(true); try { this.chat.refresh(); } catch {} res.write(`event: presence\ndata: ${this.chat.sig || '[]'}\n\n`); }
      const ping = setInterval(() => res.write(': ping\n\n'), 20000);
      req.on('close', () => { clearInterval(ping); this.clients.delete(res); if (!this.clients.size && this.chat) this.chat.setPresenceMarker(false); });
      return undefined;
    }
    if (req.method === 'POST' && url.pathname === '/api/handover') {
      if (req.headers['x-taskboard'] !== '1' || req.headers.origin) return this.json(res, 403, { error: 'forbidden' });
      const body = JSON.parse((await readBody(req)) || '{}');
      if (!this.keeper && !newer(body.version, VERSION)) return this.json(res, 409, { error: 'not newer' });
      this.json(res, 200, { ok: true });
      setImmediate(() => this.stepDown(body.version));
      return undefined;
    }
    if (req.method === 'POST' && url.pathname === '/api/op') {
      // CSRF guard: custom header forces a CORS preflight we never answer; Origin must be our own.
      if (req.headers['x-taskboard'] !== '1') return this.json(res, 403, { error: 'missing x-taskboard header' });
      if (req.headers.origin && !ALLOWED_ORIGINS.has(req.headers.origin)) return this.json(res, 403, { error: 'bad origin' });
      const body = await readBody(req);
      try {
        const { op, args } = JSON.parse(body || '{}');
        if (BROWSER_OPS.has(op) && !ALLOWED_ORIGINS.has(req.headers.origin || '')) return this.json(res, 403, { error: 'only the board page may do this' });
        return this.json(res, 200, { result: this.applyLocal(op, args) });
      } catch (e) {
        return this.json(res, 400, { error: e.message });
      }
    }
    res.writeHead(404);
    return res.end('not found');
  }

  json(res, status, obj) {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(obj));
  }

  /** Give the port to a newer session; this node continues as a follower. */
  stepDown(byVersion) {
    if (this.role !== 'leader') return;
    log(`handing the board over to v${byVersion}`);
    try { this.saveNow(); } catch (e) { log('save before handover failed', e.message); }
    clearInterval(this.usageTimer); clearInterval(this.apiTimer); this.apiTimer = null; clearInterval(this.avatarTimer); clearInterval(this.gitTimer); clearInterval(this.presenceTimer);
    if (this.chat) { this.chat.stop(); this.chat = null; }
    for (const c of this.clients) { try { c.end(); } catch { /* ignore */ } }
    this.clients.clear();
    try { this.server.close(); if (this.server.closeAllConnections) this.server.closeAllConnections(); } catch { /* ignore */ }
    this.server = null;
    this.state = null;
    this.role = 'starting'; // the watch loop / next op finds the new leader
    if (this.keeper) { log('keeper handed the board to a session'); setTimeout(() => process.exit(0), 200); }
  }

  shutdown() {
    clearInterval(this.watchTimer);
    clearInterval(this.avatarTimer);
    clearInterval(this.usageTimer);
    clearInterval(this.apiTimer);
    clearInterval(this.gitTimer);
    clearInterval(this.presenceTimer);
    if (this.chat) this.chat.stop();
    if (this.role === 'leader') {
      try { this.saveNow(); } catch (e) { log('final save failed', e.message); }
      for (const c of this.clients) { try { c.end(); } catch { /* ignore */ } }
      try { this.server.close(); } catch { /* ignore */ }
    }
  }
}

/** Raw request body as a Buffer; stops reading past the limit. */
function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    const len = Number(req.headers['content-length'] || 0);
    if (len > limit) { req.resume(); return reject(Object.assign(new Error('The file is larger than 10 MB'), { tooLarge: true })); }
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { req.removeAllListeners('data'); req.resume(); reject(Object.assign(new Error('The file is larger than 10 MB'), { tooLarge: true })); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function readBody(req, limit = 1_000_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

module.exports = { BoardNode, request, VERSION };
