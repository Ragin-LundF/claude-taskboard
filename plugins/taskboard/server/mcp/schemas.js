'use strict';
/**
 * Schema parts several tools share. They are part of the tool list agents see (tokens).
 */

const subtaskSchema = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    description: { type: 'string' },
    assignee: { type: 'string' },
    status: { type: 'string', enum: ['todo', 'in_progress', 'review', 'blocked', 'done'] },
    spec: { type: 'string' },
    dependsOn: { type: 'array', items: { type: 'string' } },
    subtasks: { type: 'array', items: { type: 'object' }, description: 'same shape' },
  },
  required: ['title'],
};

const projectProp = { type: 'string', description: 'Absolute path; default: current project' };
const optionSchema = {
  type: 'array',
  description: 'Buttons; type: accept=green, reject=red, neutral=blue',
  items: { type: 'object', properties: { label: { type: 'string' }, type: { type: 'string', enum: ['accept', 'reject', 'neutral'] }, recommended: { type: 'boolean' }, description: { type: 'string' } }, required: ['label'] },
};

module.exports = { subtaskSchema, projectProp, optionSchema };
