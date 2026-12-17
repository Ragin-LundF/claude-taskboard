'use strict';
/**
 * Tool: board_wait (the waiting itself is in ../wait.js).
 * Names, descriptions and schemas are what agents see: keep them short (every word costs tokens).
 */

module.exports = ({ boardWait }) => [
  {
    name: 'board_wait',
    description: 'Wait (no tokens) for answers to your open questions; returns when one arrives. Call once when nothing else is left, never in a loop. If it returns nothing, end your turn.',
    inputSchema: { type: 'object', properties: { timeoutMinutes: { type: 'number', description: 'default 25, max 55' }, askedBy: { type: 'string' } } },
    run: async (a, ctx) => boardWait(a, ctx),
  },
];
