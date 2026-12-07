# Claude Taskboard

**A live, dark-mode kanban board for Claude Code agents.** Agents plan big implementations as
cards, split work into subtasks, show who is working on what, ask you questions you answer in the
browser, and keep an eye on your token usage and plan limits.

It runs **only while Claude Code runs** (plus a short grace period so you can still answer): no daemon, no global server, no account, no npm install.

![Taskboard with tasks in To Do, In Progress, Blocked and Finished](docs/screenshots/board.png)

---

## Contents

- [Features](#features)
- [Install](#install)
- [Quick start](#quick-start)
- [Working with the board](#working-with-the-board)
- [Questions from agents](#questions-from-agents)
- [Usage and plan limits](#usage-and-plan-limits)
- [How it works](#how-it-works)
- [Commands and agent tools](#commands-and-agent-tools)
- [Configuration](#configuration)
- [Troubleshooting](#troubleshooting)
- [Security and privacy](#security-and-privacy)
- [Project layout](#project-layout)
- [License](#license)

## Features

- **Kanban for agent work**: To do · In progress · Review · Blocked · Finished, live in the browser.
- **Plans with subtasks**: big tasks are split into subtasks; parent cards show progress and
  finish automatically.
- **Who is working on what**: a bar of agents above the board shows who works on which card, who
  waits for you and whose session has stopped; click an agent to see only their cards.
- **Card details**: click a card for its formatted description (Markdown with checklists, tables and
  code), the agent's latest note, subtasks, questions and your decisions, work sessions with tokens,
  and its history. Edit everything right there.
- **One board for all projects**: tasks are grouped by git repository, with project tabs.
- **Questions you answer in the UI**: agents push open questions with a recommendation and
  options; you click **Accept**, **Reject**, an option, or type an answer. The agent gets it
  automatically.
- **Fast to use**: answer questions one by one with the keyboard (1–9, A, R, J/K), jump anywhere with
  the ⌘K command palette, and get a small celebration when you finish a card.
- **Usage and limits at a glance**: 5-hour and weekly plan limits as rings in the header, plus token usage
  and API-equivalent cost per day, project and model.
- **Notifications**: a desktop notification (and an optional sound) when an agent asks, waits for
  you, blocks a card or stops in the middle of a card.
- **Tokens per card**: every card shows how many tokens were spent on it; parents include their
  subtasks.
- **Light on tokens**: everything the board shows is worked out locally. The agent tools add about
  1,700 tokens to a session's context, and waiting for answers costs nothing.
- **Zero setup**: plain Node.js, no dependencies. Works with several Claude Code sessions at once.

## Install

Requires [Claude Code](https://code.claude.com) and **Node.js 18+** on your `PATH`.

In Claude Code:

```
/plugin marketplace add Ragin-LundF/claude-taskboard
/plugin install taskboard@taskboard-marketplace
```

Or from a terminal:

```bash
claude plugin marketplace add Ragin-LundF/claude-taskboard
claude plugin install taskboard@taskboard-marketplace
```

Restart your Claude Code sessions. The board is available at **http://localhost:4747** while at
least one session is running.

**Update** to the latest version:

```bash
claude plugin marketplace update taskboard-marketplace
claude plugin update taskboard@taskboard-marketplace
```

then restart your sessions. Newer sessions take the board over from older ones automatically.

## Quick start

1. Open a project in Claude Code and run:

   ```
   /kanban
   ```

   The agent analyses the current work, puts it on the board as cards (split into subtasks where
   needed) and opens the board in your browser.

2. Or just ask in your own words, e.g. *"implement the billing export and track it on the
   taskboard"*.

3. Watch the board while agents work. Answer questions when the **Inbox** shows a number.
   When cards are finished, tick them and click **Archive**.

## Working with the board

| Action | How |
|---|---|
| Filter by project | Project tabs in the header (*All projects* shows everything) |
| See one agent's cards | Click the agent in the bar above the board (click again for all) |
| Search | Search field (`/`): title, description, assignee or id (`T-12`) |
| Jump anywhere | ⌘K / Ctrl+K: cards, questions, projects and actions |
| Open a card | Click it (or Enter when it has focus): details open in the side panel; **Expand** makes it wide |
| Edit a card | Double-click it, hover → ✎, or **Edit** in its details (title, status, assignee, Markdown description with preview) |
| Move a card | Drag it to another column, or change the status in its details |
| Add a card yourself | **+ Add** in *To do*, or `N` (pick a project tab first) |
| Archive finished cards | Tick them in *Finished* → **Archive**. **Archive** in the header lists them and can restore them |
| Delete a card | Hover → ✕ → click again to confirm, or **Delete card** while editing |
| Answer questions | **Inbox** (`I`): all at once or **one by one** with the keyboard: `1`–`9` picks an option, `A` / `R` accept or reject, `J` / `K` go to the next or previous question |
| Answer many questions at once | **Accept all recommendations** at the top of the inbox (click twice) |
| Get notified | 🔔 in the header: pick what you want to hear about (questions, waiting agents, blocked cards, stopped agents, sound) |
| Usage and limits | **Usage** (`U`) or the rings in the header |

The side panel can be resized by dragging its left edge. Everything here runs in your browser and
uses no tokens.

Cards marked **auto** are mirrored automatically from an agent's own internal task list.

**Review and rework.** When a review follows, agents move a card to **Review** once it is
implemented. The reviewer finishes it, or sends it back to In progress with the findings as its
note. A card that comes back from Review or Finished gets a **Rework** badge (with the number of
rounds), its details show what has to be fixed, and the timeline records each round. So a card
never looks finished while fixes are still going on. You can be notified when a card is ready for
review.

![A card back in review after rework, with the Rework badge and the review findings](docs/screenshots/review-rework.png)

**Test plans.** When you are the reviewer, the agent sends a test plan together with the card:
short checks grouped by feature, each with the action and the expected result. It appears in the
card under **User tests** (and in the inbox). Tick what works, leave the rest open, add one comment
at the end and click **Send test results**. Every round stays in the card with its result. The agent gets
one line back, e.g. `TEST PLAN: 4 of 6 passed — OPEN: 1.3 …; 2.2 … — comment: …`, finishes the card
when everything passed, and otherwise fixes the open points and sends a new plan for round 2.

![User tests in a card: round 2 to test, round 1 with 4 of 6 passed, the open points and the comment](docs/screenshots/test-plan.png)

**Agent stopped.** A card in progress shows *working* while the Claude session that started it is
running. If that session has ended, the card shows *agent stopped* instead, so forgotten cards
don't look busy forever.

**Tokens per card.** Cards show the tokens used while an agent had them in progress (hover for
the cost estimate). When one session works on several cards at the same time, the tokens are
split between them. Parent cards add up their subtasks. Counted from the local session logs, like
the usage panel.

Both work without tokens: a `SessionStart` hook writes a tiny local file linking the Claude process
to its session (`~/.claude/taskboard/sessions/`, kept three weeks) and prints nothing.

![Card details with a formatted description, checklist, subtasks and work sessions](docs/screenshots/card-details.png)

Agents write descriptions in Markdown: headings, **bold**, lists, `- [ ]` checklists, `code`, code
blocks, tables and links are formatted. The checklist progress shows on the card and in its details.

Checklists stay up to date without costing tokens: when an agent finishes a card, all its items
are ticked, except the ones the agent names as not met (`unchecked`). While working, an agent can
tick an item with `board_update` and `check: [1]` (a few tokens, no need to resend the description).
You can tick or untick items yourself by clicking them in the card details.

![All projects view](docs/screenshots/all-projects.png)

![Command palette](docs/screenshots/command-palette.png)

### Agent avatars

Cards show a circle with the assignee's initials. If the assignee is one of your
[subagents](https://docs.claude.com/en/docs/claude-code/sub-agents) and its definition names an SVG,
the card shows that picture instead:

```markdown
---
name: Bob
description: Reviews pull requests
avatar: bob.svg
---
```

The path can be absolute, start with `~/`, or be relative to the agent file (also looked up in an
`avatars/` folder next to it). The board reads agent files from `~/.claude/agents`, from
`<project>/.claude/agents` of every project on the board, and from installed plugins; a
project's agent wins over a user agent with the same name. Names match case-insensitively, and
spaces, `-` and `_` are ignored. The board picks up changes within about 20 seconds.

This works entirely inside the board: agents don't send or read anything for it, so it costs
**no tokens**. Only `.svg` files named in an agent definition are served (by an id, never by path),
and SVG scripts never run.

## Questions from agents

Agents push the questions they need answered to the board instead of only asking in the chat:
one at a time, or a whole list at once, for example from an `OPEN_QUESTIONS.md` with id,
description and recommendation.

![Inbox with a waiting agent, typed options and Accept / Reject](docs/screenshots/questions.png)

- **Recommendation** → answer with **Accept** (green) or **Reject** (red), optionally with a
  comment or an alternative.
- **Options** have a type that sets their color: **accept** green, **reject** red, **neutral** blue
  for anything in between. The agent's recommended option is highlighted. Options with a
  description are shown as cards, for complex choices.
- **Free text** for anything else.

After you answer, the card shows **Sending…**, then **Answer saved, waiting for the agent**. When
the agent has picked it up you see **✓ received** and the question moves to the history.

Agents see your answer **right after their next step** (tool call), at the end of their turn, or
with your next message to them; an agent waiting in `board_ask` gets it immediately. This costs
**no tokens while nothing is waiting**: the board keeps a marker file only while answers wait for
pickup, and the hook checks it with a single file test (~2 ms) before doing anything else.

**Agents that wait for you.** When an agent has pushed its questions and has nothing else to do,
it calls `board_wait` instead of stopping. The call simply stays open — no model runs and no
tokens are used — and returns the moment you answer, so the agent continues by itself. The
inbox shows *"Alice is waiting for your answer"* and the questions get an *agent waiting*
chip. The wait ends after 25 minutes at the latest (then the agent ends its turn and gets your
answers with your next message, as before).

Some apps end long tool calls early. The board notices this: if an app cuts a wait short twice in
a row (within the first 5 minutes), `board_wait` turns itself off for that app and only answers
"end your turn", so an agent can never loop on it. The inbox shows per app whether waiting works
(*✓ works, longest wait 18 min* or *✕ off — ended waits after ~60s*) with a **Try again** button.
An agent that has already ended its turn can't be woken up; send it any message to hand the
answer over.

The agent receives the decision together with its own question id, for example
`Q-1 [Q-12] → CHOSE: Per plan (accept) — your recommended option`, and writes it back to its
questions file if there is one.

Agents are reminded to use the board: when they write a file whose name contains *question* or
*fragen*, and when they end a turn with questions in the chat while the project has open work on
the board. Run `/kanban-questions [file]` to push questions on demand.

The panel can be resized by dragging its left edge, or switched to **Wide** (two columns).

### More answer types (A2UI)

For questions that need more than one choice or free text, agents use
[A2UI](https://github.com/a2ui-project/a2ui) v1.0 messages with the **taskboard catalog**
([`plugins/taskboard/catalog/taskboard-catalog-v1.json`](plugins/taskboard/catalog/taskboard-catalog-v1.json)).
The catalog contains only prepared, high-level components: the agent sends one component per
question with its content, and the board renders it. That keeps agent messages about as small as
a plain question (no layout tokens), and anything outside the catalog is rejected with a clear
error.

![A2UI answer types: multiple choice, checklist, form, number](docs/screenshots/questions-a2ui.png)

| Component | Use for | You answer with |
|---|---|---|
| Decision | pick one of typed options | option cards (green / blue / red, recommended highlighted) |
| Confirm | a recommendation | Accept / Reject (+ comment) |
| MultiChoice | pick several | toggle cards |
| Checklist | confirm points | checkboxes |
| Form | a few values at once | text, number, dropdown, yes/no fields |
| Range | a number | slider with unit and recommended value |
| DateTime | a date or time | date / time picker |
| Ranking | an order | move items up and down |
| Info | a note without an answer | **Got it** |

Example message (one surface per question, `surfaceId` = the agent's question id):

```json
{"version": "1.0", "createSurface": {
  "surfaceId": "Q-31",
  "catalogId": "https://github.com/Ragin-LundF/claude-taskboard/catalog/v1",
  "components": [{"id": "root", "component": "MultiChoice",
    "question": "Which payment methods at launch?",
    "options": [{"label": "Card", "recommended": true}, {"label": "Apple Pay"}, {"label": "PayPal"}]}],
  "metadata": {"taskId": "T-1", "askedBy": "Alice"}}}
```

Answers go back as standard A2UI `action` messages (`name`, `surfaceId`, `sourceComponentId`,
`timestamp`, `context`). To save tokens, agents receive them as one short line by default
(`SELECTED: Card, Apple Pay`); `board_answers` with `format: "a2ui"` returns the raw messages.

Board files stay compatible in both directions: older versions show these questions as plain
questions with a text field and keep the extra fields when saving.

## Usage and plan limits

The header always shows what is left of your **5-hour** and **weekly** plan limits as two rings,
with the time until the reset. A ring turns amber from 75 % used and red from 90 %; hover for the
details and the pace.

![Compact plan-limit indicator in the header](docs/screenshots/header-limits.png)

Click **Usage** for details: % left, reset time and pace ("on track", "ahead of pace",
"limit reached around 15:40 at this pace"), plus token usage and cost today, over 7 and 30 days,
per day, per model and for active sessions.

![Usage panel](docs/screenshots/usage.png)

### Where the plan limits come from

Choose the source in the usage panel (**Plan limits from**):

| Source | Works in | How |
|---|---|---|
| **Status line** (default) | Claude Code in a terminal | Run **`/taskboard-limits`** once. It adds a small status-line bridge to `~/.claude/settings.json` (backed up first; an existing status line is kept and still shown). Claude Code passes your Pro/Max `rate_limits` to it with every response. |
| **Usage API** | Everywhere: chat windows (e.g. Orca), the desktop app, IDEs, the terminal | The board asks Anthropic's usage endpoint every 2.5 minutes with your Claude Code login. It tries the stored logins one after another until one is accepted: the macOS Keychain item *Claude Code-credentials* (macOS asks once), then `~/.claude/.credentials.json`, then other *Claude Code-credentials-…* Keychain items. **This endpoint is not officially documented and may change.** |
| **Both** | | Shows whichever source has the newest numbers. |

Undo the status-line setup with `/taskboard-limits remove`.

### Token usage and cost

Token usage is read from Claude Code's local session logs (`~/.claude/projects/**/*.jsonl`, last
35 days). Cost is an **API list-price estimate**: on a subscription it shows what the same usage
would cost on the API, not what you pay. Prices can be overridden in
`~/.claude/taskboard/pricing.json`:

```json
[{ "match": "opus-5-5", "in": 4, "out": 20, "cr": 0.2, "cw": 5 }]
```

(USD per million tokens: input, output, cache read, cache write.)

## How it works

```
Claude session 1 ─ MCP server (stdio) ─┐  wins port 4747 → LEADER: state, web UI, ~/.claude/taskboard/board.json
Claude session 2 ─ MCP server (stdio) ─┤  port taken     → FOLLOWER: forwards tool calls to the leader
Claude session 3 ─ MCP server (stdio) ─┘
```

- Claude Code starts the plugin's MCP server with each session and stops it when the session
  ends. The first one to get the port serves the board; the others forward to it.
- If the leader's session ends, another session takes over within about 2 seconds and reloads the
  state from disk; the browser reconnects by itself.
- When the last session ends, a small keeper process keeps the board open for a while, so you can
  still answer questions (they are saved and delivered when the agent continues). It uses no
  tokens, stops after 30 minutes without anyone using the board (4 hours at most), and hands over
  immediately when a new session starts. Set `TASKBOARD_LINGER_MIN=0` to stop the board together
  with the last session.
- A session with a newer plugin version takes the board over from an older one automatically.
- Hooks keep the board current: they mirror agents' internal task lists, deliver your answers to
  the session that asked, and remind agents to push their questions.
- Everything is stored in `~/.claude/taskboard/board.json`.

## Commands and agent tools

**Slash commands**

| Command | What it does |
|---|---|
| `/kanban [what to plan]` | Analyse the current work, put it on the board, open the browser |
| `/kanban-questions [file]` | Push open questions from a file or the conversation |
| `/taskboard-limits [remove]` | Install (or remove) the status-line bridge for plan limits |

**Agent tools** (used automatically through the bundled skill; you can also ask for them)

| Tool | Purpose |
|---|---|
| `board_open` | Start or find the board, return its URL |
| `board_list` | List tasks of the current project (or all) |
| `board_plan` | Create many tasks at once, with nested subtasks |
| `board_add`, `board_split` | Add a task / split a task into subtasks |
| `board_start`, `board_finish`, `board_update` | Claim with an assignee, finish with a note, change status (incl. *blocked*) |
| `board_ask` | Ask one question (waits for the answer by default) |
| `board_ask_many` | Push a list of questions with ids, recommendations and typed options |
| `board_ui` | Ask with A2UI v1.0 messages and the taskboard catalog (all answer types) |
| `board_wait` | Wait for answers without using tokens; returns as soon as you answer |
| `board_answers` | Fetch answers that have not been delivered yet |
| `board_usage` | Plan limits and token usage as text |

## Configuration

Environment variables; set them in `~/.claude/settings.json` under `"env"` so every session uses
the same values.

| Variable | Default | Purpose |
|---|---|---|
| `TASKBOARD_PORT` | `4747` | Port of the board (all sessions must use the same) |
| `TASKBOARD_HOME` | `~/.claude/taskboard` | Where `board.json` and helper files are stored |
| `TASKBOARD_MIRROR` | on | `0` stops mirroring agents' internal task lists |
| `TASKBOARD_QUESTION_NUDGE` | on | `0` stops reminding agents to push questions |
| `TASKBOARD_USAGE` | on | `0` turns off the token usage panel |
| `TASKBOARD_LIMITS_POLL_MS` | `150000` | Poll interval for the Usage API source |
| `TASKBOARD_AGENT_NAME` | `Claude <session>` | Assignee name for mirrored cards |
| `TASKBOARD_LINGER_MIN` | `30` | Keep the board open this long after the last session ends while nobody uses it (`0` = stop immediately) |
| `TASKBOARD_LINGER_MAX_MIN` | `240` | Upper limit for keeping the board open after the last session |

## Troubleshooting

**The board doesn't open.** It only runs while a Claude Code session with the plugin is running (and up to 30 minutes after the last one ended).
Check with `/mcp` that the `taskboard` server is connected, and that `node --version` is 18 or
newer.

**Port 4747 is in use.** Set `TASKBOARD_PORT` to a free port in `~/.claude/settings.json` → `env`.

**"Version mismatch" banner.** An older Claude session still serves the board. Restart your Claude
sessions once; from v1.6 on, newer sessions take over automatically.

**"limits: not connected" / "no data from Claude Code".** With the *Status line* source, only
Claude Code in a terminal delivers limits (chat windows and the desktop app don't run status
lines), and only on Pro/Max plans after the first response. Run `/taskboard-limits`, or switch to
the *Usage API* source. `~/.claude/taskboard/.statusline-debug.json` shows what the status line
receives (field names only).

**Buttons seem to do nothing.** Look for an error message in the card or at the bottom right. It
usually means the version-mismatch case above.

## Security and privacy

- The board listens on **127.0.0.1 only**. It rejects foreign `Host` headers (DNS rebinding), and
  write requests need a custom header and a same-origin `Origin`, so other websites can't change
  your board.
- Everything stays on your machine in `~/.claude/taskboard/`. Nothing is sent anywhere, except
  with the optional **Usage API** source: then your Claude Code login token is read when needed,
  kept in memory only, and sent only to Anthropic's usage endpoint.
- The status-line setup backs up `~/.claude/settings.json` before changing it.

## Project layout

```
.claude-plugin/marketplace.json      marketplace definition (this repo is the marketplace)
plugins/taskboard/
  .claude-plugin/plugin.json         plugin manifest; starts server/mcp.js with every session
  server/mcp.js                      MCP server (stdio): agent tools
  server/lib/node.js                 leader election, HTTP API, live updates (SSE), handover
  server/lib/board.js                board state and operations
  server/lib/usage.js                token usage from session logs
  server/lib/planlimits.js           Usage API source for plan limits
  server/lib/a2ui.js                 A2UI v1.0 messages, catalog validation, action messages
  server/lib/avatars.js              agent avatars from agent definitions
  server/lib/sessions.js             Claude process ↔ session (agent stopped, tokens per card)
  server/keeper.js                   keeps the board open for a while after the last session
  catalog/taskboard-catalog-v1.json  the A2UI component catalog (JSON Schema)
  ui/index.html                      the board (single file, no build step)
  skills/taskboard/SKILL.md          how agents use the board
  commands/                          /kanban, /kanban-questions, /taskboard-limits
  hooks/                             task mirroring, answer delivery, question reminders
  scripts/                           status-line bridge and its setup
docs/screenshots/                    images for this README
```

No build step and no dependencies: edit the files and restart your Claude sessions.

## License

[MIT](LICENSE) © 2026 Ragin-LundF
