'use strict';
/**
 * Tool registry: the order here is the order of the tool list agents see. Each file holds one tool group
 * and gets the shared context ({ node, project, ready, send, agent, withProject, openBrowser, boardWait }).
 */

const GROUPS = ['./board', './tasks', './questions', './review', './wait', './answers', './usage'];

function createTools(ctx) {
  return GROUPS.flatMap((g) => require(g)(ctx));
}

module.exports = { createTools };
