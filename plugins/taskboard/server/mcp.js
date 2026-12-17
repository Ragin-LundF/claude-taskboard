#!/usr/bin/env node
'use strict';
/**
 * Taskboard MCP server (stdio). Claude Code starts one per session and stops it
 * when the session ends; stdin closing is our signal to shut down.
 *
 * This file only wires the parts together: mcp/protocol.js speaks JSON-RPC, mcp/tools/ holds the tools,
 * lib/node/ runs the board (leader or follower).
 */
const { detectProject, PORT } = require('./lib/config');
const { BoardNode } = require('./lib/node');
const { serve, send } = require('./mcp/protocol');
const { createTools } = require('./mcp/tools');
const { createWaiter } = require('./mcp/wait');
const { createCaller } = require('./mcp/caller');
const { createShutdown } = require('./mcp/lifecycle');
const { refreshStatuslineBridge, openBrowser } = require('./mcp/system');

const VERSION = '1.23.0';
const project = detectProject(process.env.CLAUDE_PROJECT_DIR || process.cwd());
const node = new BoardNode();
refreshStatuslineBridge();
const ready = node.start().catch((e) => process.stderr.write(`[taskboard] start failed: ${e.message}\n`));

const waiter = createWaiter({ node, project, send });
const { agent, withProject } = createCaller(project);
const tools = createTools({ node, project, ready, send, agent, withProject, openBrowser, boardWait: waiter.boardWait });
const shutdown = createShutdown({ node, waiter });

serve({
  tools, ready, version: VERSION,
  instructions: `Kanban taskboard at http://localhost:${PORT}. Use the taskboard skill for the workflow.`,
  onInitialize: (info) => waiter.setClient(info),
  onClose: shutdown,
});
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
process.on('SIGHUP', shutdown);
