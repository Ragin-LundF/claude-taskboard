'use strict';
/**
 * MCP over stdio: one JSON-RPC message per line. Answers initialize, ping, tools/list and tools/call,
 * and passes cancellations on to running tool calls.
 */

const readline = require('readline');

const SUPPORTED_PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

function send(msg) { process.stdout.write(`${JSON.stringify(msg)}\n`); }

/**
 * Serves the tools until stdin closes. opts: { tools, ready, version, instructions, onInitialize(clientInfo), onClose }.
 * A tool is { name, description, inputSchema, run(args, ctx) }; ctx carries progressToken and cancelled.
 */
function serve({ tools, ready, version, instructions, onInitialize, onClose }) {
  const running = new Map();

  async function handle(msg) {
    const { id, method, params } = msg;
    const isRequest = id !== undefined && id !== null;
    try {
      let result;
      switch (method) {
        case 'initialize': {
          const requested = params && params.protocolVersion;
          onInitialize((params && params.clientInfo) || null);
          result = {
            protocolVersion: SUPPORTED_PROTOCOLS.includes(requested) ? requested : SUPPORTED_PROTOCOLS[0],
            capabilities: { tools: {} },
            serverInfo: { name: 'taskboard', version },
            instructions,
          };
          break;
        }
        case 'ping': result = {}; break;
        case 'tools/list':
          result = { tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) };
          break;
        case 'tools/call': {
          const tool = tools.find((t) => t.name === params.name);
          if (!tool) throw Object.assign(new Error(`Unknown tool ${params.name}`), { code: -32602 });
          await ready;
          const ctx = { progressToken: params._meta && params._meta.progressToken, cancelled: false };
          running.set(id, ctx);
          try {
            const text = await tool.run(params.arguments || {}, ctx);
            result = { content: [{ type: 'text', text }] };
          } catch (e) {
            result = { content: [{ type: 'text', text: `Error: ${e.message}` }], isError: true };
          } finally {
            running.delete(id);
          }
          break;
        }
        case 'notifications/cancelled': {
          const ctx = params && running.get(params.requestId);
          if (ctx) ctx.cancelled = true;
          return;
        }
        default:
          if (!isRequest) return; // notifications (initialized, cancelled, …)
          throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 });
      }
      if (isRequest) send({ jsonrpc: '2.0', id, result });
    } catch (e) {
      if (isRequest) send({ jsonrpc: '2.0', id, error: { code: e.code || -32603, message: e.message } });
    }
  }

  const rl = readline.createInterface({ input: process.stdin });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); return; }
    handle(msg);
  });
  rl.on('close', onClose);
}

module.exports = { serve, send, SUPPORTED_PROTOCOLS };
