'use strict';
/**
 * Tools: board_open, board_list.
 * Names, descriptions and schemas are what agents see: keep them short (every word costs tokens).
 */

const { formatList } = require('../format/tasks');
const { projectProp } = require('../schemas');

module.exports = ({ node, project, ready, openBrowser }) => [
  {
    name: 'board_open',
    description: 'Start/find the board; returns URL and project.',
    inputSchema: { type: 'object', properties: { launchBrowser: { type: 'boolean' } } },
    run: async (a) => {
      await ready;
      if (node.role === 'conflict') throw new Error(node.conflict);
      if (a.launchBrowser) openBrowser(node.url);
      return `Taskboard: ${node.url}\nProject: ${project.name} (${project.path})\nThis session is the board ${node.role}.`;
    },
  },
  {
    name: 'board_list',
    description: 'List tasks (open by default). Check before adding to avoid duplicates.',
    inputSchema: { type: 'object', properties: { includeFinished: { type: 'boolean' }, allProjects: { type: 'boolean' }, project: projectProp } },
    run: async (a) => formatList(await node.op('list', { ...a, project: a.project || project.path })),
  },
];
