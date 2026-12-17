'use strict';
/**
 * Operations: the user answers, parks, dismisses or reopens questions; agents close them when told to.
 */

const { structuredAnswer, composeAnswer } = require('../answers');
const { resolveQid, str, now } = require('../core');
const { addFindings } = require('../findings');
const { dropLaterNotice, pushMessage } = require('../messages');
const { cleanAttachments, withFiles } = require('../notes');
const { qBrief, findByExternal } = require('../questions');

const ops = {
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
};

module.exports = ops;
