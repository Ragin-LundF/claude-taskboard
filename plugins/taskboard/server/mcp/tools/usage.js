'use strict';
/**
 * Tool: board_usage.
 * Names, descriptions and schemas are what agents see: keep them short (every word costs tokens).
 */

const { formatUsage } = require('../format/usage');

module.exports = ({ node, project }) => [
  {
    name: 'board_usage',
    description: 'Token usage and cost estimate (today, 5h block, 7/30 days).',
    inputSchema: { type: 'object', properties: {} },
    run: async () => {
      const u = await node.op('usage', {});
      return formatUsage({ ...(u || { pending: true }), limits: await node.op('limitsGet', {}) }, project);
    },
  },
];
