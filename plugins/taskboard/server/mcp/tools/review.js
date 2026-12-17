'use strict';
/**
 * Tool: board_review.
 * Names, descriptions and schemas are what agents see: keep them short (every word costs tokens).
 */

const { reviewText } = require('../format/tasks');

module.exports = ({ node }) => [
  {
    name: 'board_review',
    description: 'Review info: spec, checklist, open findings, files changed since last review, tests.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    run: async (a) => reviewText(await node.op('reviewInfo', { id: a.id })),
  },
];
