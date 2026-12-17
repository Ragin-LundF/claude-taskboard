/**
 * Constants, local storage, DOM helpers and the board data the page shows.
 */

export const UI_VERSION = '1.23.0';

export const COLUMNS = [
  { status: 'todo', label: 'To do', c: '--todo' },
  { status: 'in_progress', label: 'In progress', c: '--doing' },
  { status: 'review', label: 'Review', c: '--rev' },
  { status: 'blocked', label: 'Blocked', c: '--block' },
  { status: 'done', label: 'Finished', c: '--done' },
];

export const STATUS = Object.fromEntries(COLUMNS.map((c) => [c.status, c]));

export const AVATAR_COLORS = ['#7c8cff', '#f5b84b', '#3ddc97', '#ff8fa3', '#5cc8ff', '#c792ea', '#ffcb6b', '#89ddff'];

export const STRUCTURED_KINDS = ['MultiChoice', 'Checklist', 'Form', 'Range', 'DateTime', 'Ranking', 'TestPlan'];

export const KIND_LABEL = { Decision: 'Choose one', Confirm: 'Accept or reject', MultiChoice: 'Choose any', Checklist: 'Checklist', Form: 'Form', Range: 'Number', DateTime: 'Date / time', Ranking: 'Order', Info: 'Note', TestPlan: 'Test plan' };

export const DECISION = { accept: 'Accepted', reject: 'Rejected', option: 'Chosen', answer: 'Answered', dismissed: 'Dismissed', submit: 'Submitted', acknowledge: 'Acknowledged' };

export const store = {
  get(k, d) { try { const v = localStorage.getItem('taskboard.' + k); return v == null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('taskboard.' + k, v); } catch { /* ignore */ } },
};

export const $ = (s) => document.querySelector(s);

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const num = (id) => Number(String(id).slice(2));

export let state = { projects: {}, tasks: [], questions: [] };
export function assignState(v) { state = v; }

export let loaded = false;
export function assignLoaded(v) { loaded = v; }

 // the first state from the server has arrived
export let usage = null;
export function assignUsage(v) { usage = v; }

export const S = {
  project: new URLSearchParams(location.search).get('project') || store.get('project', '__all'),
  search: '', agent: null,
  side: null, sel: null, editing: false, preview: false, draft: null, dtab: 'ov', round: {}, texp: null,
  inboxMode: store.get('inboxMode', 'list'), focusIdx: 0, ifilter: store.get('inboxFilter', 'all'),
  usageAll: store.get('usageAll', '0') === '1', archAll: store.get('archAll', '0') === '1',
  lane: store.get('lane', 'in_progress'), dock: store.get('dock', '0') === '1', confirmArch: false,
  adding: false, focusAdd: false, showHistory: false, confirmBulk: false, confirmDelete: null, confirmQDelete: null,
  noteDraft: '', noteProject: null, noteTo: '', noteEdit: null, noteEditText: null,
};

export const qDrafts = {};

export const qAtt = {};

 // 1.20: files attached to a draft answer (by question id) or to the note being written ('note')
export const qInput = {};

export const pending = {};

export const checked = new Set();

export let prevQuestions = null;
export function assignPrevQuestions(v) { prevQuestions = v; }

export let dragId = null;
export function assignDragId(v) { dragId = v; }

export let renderPending = false;
export function assignRenderPending(v) { renderPending = v; }
