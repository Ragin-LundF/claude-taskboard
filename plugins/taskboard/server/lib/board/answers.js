'use strict';
/**
 * Answer options and the answer text the agent receives, also for structured components.
 */

const { str } = require('./core');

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

module.exports = { composeAnswer, ACCEPT_RE, REJECT_RE, RECOMMENDED_RE, normOption, structuredAnswer };
