'use strict';
/**
 * Who calls: the Claude process behind this MCP server, and the current project as default.
 */

const { claudePid } = require('../lib/agents/sessions');

function createCaller(project) {
  let agentPidCache = null;
  /** Adds the Claude process this MCP server belongs to (lets the board see when a card's agent stops). */
  function agent(a) {
    if (agentPidCache == null) { try { agentPidCache = claudePid(process.ppid); } catch { agentPidCache = process.ppid; } }
    return { ...a, agentPid: agentPidCache };
  }

  function withProject(a) {
    if (a.project) return { ...a, projectName: undefined };
    return { ...a, project: project.path, projectName: project.name };
  }

  return { agent, withProject };
}

module.exports = { createCaller };
