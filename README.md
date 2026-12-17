# Claude Taskboard

**A live kanban board of dark glass for Claude Code agents.** Agents plan big implementations as
cards, split work into subtasks, show who is working on what, ask you questions you answer in the
browser, and keep an eye on your token usage and plan limits.

It runs **only while Claude Code runs** (plus a short grace period so you can still answer): no daemon, no global server, no account, no npm install.

![Taskboard: To do, In progress, Review and Blocked, finished cards in the bar at the bottom, agent pets in the corner](docs/screenshots/board.jpg)

---

## Contents

- [Features](#features)
- [Install](#install)
- [Quick start](#quick-start)
- [Working with the board](#working-with-the-board)
- [Staying on track](#staying-on-track)
- [Questions from agents](#questions-from-agents)
- [Usage and plan limits](#usage-and-plan-limits)
- [How it works](#how-it-works)
- [Commands and agent tools](#commands-and-agent-tools)
- [Configuration](#configuration)
- [Troubleshooting](#troubleshooting)
- [Security and privacy](#security-and-privacy)
- [Project layout](#project-layout)
- [License](#license)

What changed in each version: [CHANGELOG.md](CHANGELOG.md).

## Features

- **Kanban for agent work**: To do · In progress · Review · Blocked, live in the browser. Finished
  cards move to a slim bar at the bottom, so the work still to do gets the space. Empty columns
  shrink to a thin strip.
- **Plans with subtasks**: big tasks are split into subtasks; parent cards show progress and
  finish automatically.
- **Who is working on what**: the agents' avatars in the header show who works, who waits for you
  and whose session has stopped; click them for details, or click an agent to see only their cards.
- **Agent pets and live chat**: each running session shows as a small animated pet that tells you
  when the agent works, needs you or finished. Click it to follow the conversation live, write to
  the agent and answer its permission prompts from the browser.
- **Assign cards yourself**: give a card to one or more agents, or to yourself. Agents keep your
  choice, take the cards you gave them first and leave yours alone.
- **Let an agent test for you**: tell an agent in the chat to run a test plan or answer a question
  itself, and it records the result on the board and closes it.
- **Guard rails for parallel agents**: a warning when two agents change the same file, an optional
  plan approval before agents start, and a gate that keeps cards out of Review until the checklist,
  tests and findings are in order.
- **Workflow templates**: create a feature (spec, UX review, build, review) or a bug fix as
  assigned subtasks that wait for each other, in one step.
- **Reports**: a timeline of who worked, waited or was blocked, insights on rework and review, and
  release drafts (changelog and test plan) from finished cards.
- **Card details**: click a card for a large view with three tabs (Overview, User tests, Activity):
  its formatted description (Markdown with checklists, tables and
  code), the agent's latest note, subtasks, questions and your decisions, work sessions with tokens,
  and its history. Edit everything right there.
- **One board for all projects**: tasks are grouped by git repository. The project switcher (`P`)
  finds a project as you type and keeps pinned and recent projects at the top, however many you have.
- **Questions you answer in the UI**: agents push open questions with a recommendation and
  options; you click **Accept**, **Reject**, an option, or type an answer. The agent gets it
  automatically.
- **Attachments and notes**: add screenshots or logs to an answer by drag and drop, paste or
  upload, and leave notes for a project that an agent picks up when it finishes its current step.
- **Fast to use**: answer questions one by one with the keyboard (1–9, A, R, J/K), jump anywhere with
  the ⌘K command palette, and get a small celebration when you finish a card. A small counter in the
  header shows cards finished today, the last 7 days and your day streak.
- **Usage and limits at a glance**: 5-hour and weekly plan limits as rings in the header, plus token usage
  and API-equivalent cost per day, project and model.
- **Staying on track**: the board records which files an agent changed and whether its tests
  passed, links a card to its spec section, keeps review findings as a checklist, shows how long a
  card has been in its column, and tells you what happened while you were away. You can message,
  pause and continue an agent, and set token budgets, all from the browser.
- **Notifications**: a desktop notification (and an optional sound) when an agent asks, waits for
  you, needs your permission, finishes its turn, blocks a card or stops in the middle of a card.
- **Tokens per card**: every card shows how many tokens were spent on it; parents include their
  subtasks.
- **Light on tokens**: everything the board shows is worked out locally. The agent tools add about
  1,900 tokens to a session's context, and waiting for answers costs nothing.
- **Works on small screens**: on a narrow window the columns scroll sideways; on a phone you switch
  columns with tabs.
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
   Finished cards collect in the bar at the bottom; **Archive** there clears them away.

## Working with the board

| Action | How |
|---|---|
| Switch project | The project button in the header or `P`: type to search, ↑ ↓ and Enter, ☆ pins a project to the top (*All projects* shows everything) |
| Remove an old project | In the project switcher, hover the project and click the bin icon (or ⌘K → *Remove … from the board*). You confirm first; its cards and questions leave the board, your files stay untouched. Projects whose folder is gone are marked *folder not found* |
| See one agent's cards | Click the avatars in the header, then an agent (click again, or *Only … ✕*, for all) |
| Filter cards | Filter field (`/`): title, description, assignee or id (`T-12`) |
| Jump anywhere | ⌘K / Ctrl+K: cards, questions, projects and actions |
| Open a card | Click it (or Enter when it has focus): it opens in a large window with the tabs **Overview**, **User tests** and **Activity**. Esc or a click outside closes it |
| Edit a card | Double-click it, hover → ✎, or **Edit** in its details (title, status, Markdown description with preview) |
| Assign a card | In its details, **Assigned to → Change**: tick yourself, agents of the project or your own agents, or type a name (Enter adds it). It saves right away; **Clear** gives the card back to the agents. See [Assigning cards](#assigning-cards) |
| Move a card | Drag it to another column, or click a status at the top of its details |
| Finish a card | Drag it onto the **Finished** bar at the bottom (drag it back out to reopen it) |
| See finished cards | The **Finished** bar shows the latest; ˄ or `D` opens all of them, grouped by day |
| Add a card yourself | **+** in *To do*, or `N` (pick a project first) |
| Archive finished cards | **Archive** in the Finished bar (click twice for all), or open the bar, tick cards and click **Archive N**. **Archived N** in the bar (or ⌘K → *Open the archive*) lists archived cards and restores them; switch to **All projects** there to see every project |
| Delete a card | Hover → ✕ → click again to confirm, or **Delete card** while editing |
| Answer questions | **Inbox** (`I`): test plans and questions in their own sections, filtered with *All / Questions / Tests*; all at once or **one by one** with the keyboard: `1`–`9` picks an option, `A` / `R` accept or reject, `J` / `K` go to the next or previous question |
| Answer many questions at once | **Accept all recommendations** at the top of the inbox (click twice) |
| Attach a screenshot or log | Drop it on the question, paste it into the comment field, or click **Attach** (up to 5 files, 10 MB each); the agent gets the file paths with your answer |
| Tell the project something that is not a task | Inbox → **Notes** (`W` on the board): an agent picks the note up when it finishes its current step |
| Watch an agent and write to it | Click its pet at the bottom right, **Chat** in the agents popover, or `C`. See [Agent pets and live chat](#agent-pets-and-live-chat) |
| Keep the inbox open while testing | Dock it left or right with the buttons in its header, drag it by the header, resize it by its edges |
| Put a question aside | **For later** on a question (`L` one by one) moves it to the inbox's **Later** tab: it no longer counts in the inbox number or turns the button red, and the agent is told once not to wait for it. **Back to inbox** moves it back; you can also answer it right in the *Later* tab |
| Get notified | 🔔 in the header: pick what you want to hear about (questions, waiting agents, blocked cards, stopped agents, sound) |
| Usage and limits | The rings in the header or `U` |
| Create a feature or bug fix from a template | **+** in *To do*, pick *Feature* or *Bug fix* next to the title, choose who does each step, Enter. Own templates: `~/.claude/taskboard/templates.json` (`[{"name": "…", "steps": [{"title": "…", "agent": "…"}]}]`) |
| Timeline, insights, release drafts | **Reports** (`R` or ⌘K). See [Reports](#reports) |
| Approve plans first, gate before Review | Reports → *Rules for* the project, or ⌘K |
| Version | Under the title, with a dot that is green while the board is live; also at the top of ⌘K |

Everything here runs in your browser and uses no tokens.

![Finished cards: the bar at the bottom opened, grouped by day, with checkboxes for the archive](docs/screenshots/finished-dock.jpg)

Cards marked **auto** are mirrored automatically from an agent's own internal task list.

### Guard rails for parallel work

- **File conflicts.** The board knows which files each agent edits. When two agents change the same
  file within an hour, both cards get a red *file conflict* chip, the inbox lists them under
  *Cards*, and the second agent gets one line asking it to agree with the other first.
- **Approve plans first** (per project, off by default). A new plan from an agent stays in To do
  with a *plan* chip, and you get a question in the inbox. Change or delete cards if you like, then
  approve. Reject removes the planned cards and sends your comment, and the agent plans again.
  Agents can't start planned cards.
- **Gate before Review** (per project, on by default). An agent's move to Review is held back while
  checklist items are open, the last test run failed or findings are open; the agent gets one line
  with what is missing. You can move cards yourself at any time.

### Reports

`R` or ⌘K → *Reports*. Everything is worked out in the browser from data the board already has.

- **Timeline**: one lane per agent for a day, with when it worked, waited for your answer or was
  blocked. Hover a bar for the card.
- **Insights**: cards sent back most often, files with the most review findings, average time in
  Review, tokens per finished card and cards finished per day.
- **Release**: tick finished cards, enter a version and create a release. You get a changelog draft
  (titles and results) and a test plan draft (the cards' test plans or checklists). **Copy** it, or
  **Write draft** to `.taskboard/releases/<version>.md` in the project (a folder that stays out of
  git; the board never writes over a file it didn't write). Finished cards show *committed* once a
  git commit after their work touches their files.

![Reports, Timeline: one lane per agent with working, waiting and blocked times, and the project rules](docs/screenshots/reports-timeline.jpg)

![Reports, Release: finished cards not in a release, and the 2.4.0 draft with changelog and test plan](docs/screenshots/reports-release.jpg)

### Assigning cards

Agents usually set who works on a card when they start it. You can decide it yourself: open the
card, click **Change** next to **Assigned to**, and tick one or more names. The picker lists you,
the agents of the project (`.claude/agents/`), your own agents (`~/.claude/agents/`) and names
already used on the project's cards. Type to filter, or type a new name and press Enter.

![Card details with the assign picker open: you, and the agents with their avatars](docs/screenshots/assign-picker.jpg)

- **It is a label, nothing starts.** The board never launches an agent. An agent sees the card as
  its own when it asks for its next card (`board_finish` with `next: true`): cards you gave it come
  first, then unassigned ones. Cards you gave to other names are skipped.
- **Cards assigned to you** are left to you. An agent that tries to start one is told to leave it,
  or to ask you to add it to the card.
- **Agents keep your choice.** `board_start`, `board_update` and Claude's own task list can't
  change it. If another agent starts the card anyway, the card keeps your names and its details say
  who is working on it.
- **Clear** removes your choice, and the agents assign the card again as before.
- The card shows the avatars (up to three), the first name with "+2" for more, and a small 🔒.
  An older board version shows only the first name.

**Review and rework.** When a review follows, agents move a card to **Review** once it is
implemented. The reviewer finishes it, or sends it back to In progress with the findings as its
note. A card that comes back from Review or Finished gets a **Rework** badge (with the number of
rounds), its details show what has to be fixed, and the timeline records each round. So a card
never looks finished while fixes are still going on. You can be notified when a card is ready for
review.

![Cards back in progress and in review after rework, with the rework badge and the findings](docs/screenshots/review-rework.jpg)

**Test plans.** When you are the reviewer, the agent sends a test plan together with the card:
short checks grouped by feature, each with the action and the expected result. It appears in the
card under **User tests** (and in the inbox). Mark each point **Pass** or **Open**, add one comment
at the end and click **Send test results**; points you didn't mark are sent as open. Every round
stays in the card with its result, one tab per round. The agent gets
one line back, e.g. `TEST PLAN: 4 of 6 passed — OPEN: 1.3 …; 2.2 … — comment: …`, finishes the card
when everything passed, and otherwise fixes the open points and sends a new plan for round 2.

**Let the agent test.** Tell the agent in the chat to run the test plan itself (or to answer an open
question for you). It reads the numbered checks, runs them, and records the result with
`board_answers` and `close`: which points passed, plus a comment. The test plan then shows
*Tested by Bob*, open points become findings, and the agent carries on as if you had sent the
result. **Change** reopens it if you disagree. Agents only do this when you ask.

![User tests in a card: round 2 with Pass and Open per point, round 1 with 3 of 4 passed, and the comment](docs/screenshots/test-plan.jpg)

**Agent stopped.** A card in progress shows *working* while the Claude session that started it is
running. If that session has ended, the card shows *agent stopped* instead, so forgotten cards
don't look busy forever.

**Tokens per card.** Cards show the tokens used while an agent had them in progress (hover for
the cost estimate). When one session works on several cards at the same time, the tokens are
split between them. Parent cards add up their subtasks. Counted from the local session logs, like
the usage panel.

Both work without tokens: a `SessionStart` hook writes a tiny local file linking the Claude process
to its session (`~/.claude/taskboard/sessions/`, kept three weeks) and prints nothing.

![Card details: note, specification, checklist, an open question, assignment, file conflict, changes and work sessions](docs/screenshots/card-details.jpg)

Agents write descriptions in Markdown: headings, **bold**, lists, `- [ ]` checklists, `code`, code
blocks, tables and links are formatted. The checklist progress shows on the card and in its details.

Checklists stay up to date without costing tokens: when an agent finishes a card, all its items
are ticked, except the ones the agent names as not met (`unchecked`). While working, an agent can
tick an item with `board_update` and `check: [1]` (a few tokens, no need to resend the description).
You can tick or untick items yourself by clicking them in the card details.

![All projects with the project switcher open: pinned, recent and all projects](docs/screenshots/all-projects.jpg)

![Command palette](docs/screenshots/command-palette.jpg)

On a phone the board shows one column at a time with tabs to switch:

<img src="docs/screenshots/mobile.jpg" alt="The board on a phone" width="300">

### Agent avatars

Cards show a square with the assignee's initials. If the assignee is one of your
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
`avatars/` folder next to it). If the cards use another name than the agent file (e.g. the agent
is `code-reviewer` but works as *Walter*), add `displayName: Walter` or `aliases: [Walter, Walt]`.
SVGs up to 5 MB work. **⌘K → Check agent avatars** lists every agent file with an avatar entry,
the names it matches, and why an avatar is missing. The board reads agent files from `~/.claude/agents`, from
`<project>/.claude/agents` of every project on the board, and from installed plugins; a
project's agent wins over a user agent with the same name. Names match case-insensitively, and
spaces, `-` and `_` are ignored. The board picks up changes within about 20 seconds.

This works entirely inside the board: agents don't send or read anything for it, so it costs
**no tokens**. Only `.svg` files named in an agent definition are served (by an id, never by path),
and SVG scripts never run.

### Agent pets and live chat

Every Claude Code session that runs in a project on the board shows as a small pet in the bottom
right corner, made from the agent's avatar (initials when it has none). The pet tells you what the
agent does without looking at its terminal:

| Pet | Meaning |
|---|---|
| Bobs, with a turning ring | Working. Hover to see its last step, like "Edit board.js". |
| Hops, amber ring and "!" | Needs you: a permission prompt or a question in the terminal. |
| Calm amber ring, "Your turn" | Finished its turn and waits for your reply in the chat window. |
| Green ring and a check | Just finished its turn. |
| Dimmed | Idle for a few minutes. |

Click a pet to open its **chat window**. You can also use **Chat** in the agents popover in the
header, **Open chat** in a card's details, the command palette, or `C`. The window shows the
conversation live: your prompts on the right, the agent's replies on the left, and its tool calls
grouped into one line ("3 steps: Read … · Bash Run tests"). Move it by its header, resize it by
its edges, or dock it left or right so the board stays usable. It reads Claude Code's own session
log on your machine and uses no tokens.

![Chat window docked on the right: Bob's conversation with grouped tool steps, the pets in the corner](docs/screenshots/chat.jpg)

**Writing to the agent.** A plugin can't type into a running terminal, so your message takes the
next way in. The line above the text field always says which one:

- **While the agent works**, your message arrives after its next step.
- **When it finishes a turn while the chat window is open**, the session waits for your reply in
  the window (up to 5 minutes; the terminal waits too). Your reply becomes its next instruction.
  Close the window or click **Release** to end the wait at once.
- **When it already waits at its prompt** (it finished while the window was closed), nothing from
  the board gets in. Type in the terminal; your message arrives together with that prompt. Keep
  the window open next time and it waits for you.

**Permission prompts.** Turn on **Answer permission prompts here** in the chat window. While the
window is open, a permission prompt waits up to 60 seconds for **Allow once** or **Deny** on the
board, then shows in the terminal as usual. The board never adds permanent permission rules.

## Staying on track

These features keep you in the loop on long, multi-agent work. All of them are worked out by the
board and the hooks on your machine; agents spend tokens only where a line says so.

| What | Where you see it | Tokens |
|---|---|---|
| **Spec link**: a card points to `docs/spec.md#section`; the board shows only that section | card detail, *Specification* | 0 (the agent gets the link, not the text) |
| **Changed files and tests**: while a card is in progress, the board records the files it changes (from a hook, and from git for files changed any other way, such as shell commands or another agent runner), and the result of test commands (Gradle, Maven, npm/pnpm/yarn/bun, Jest, Vitest, Playwright, pytest, go, cargo, dotnet) | card detail, *Changes* with *Diff* against the last commit; ✓/✗ on the card | 0 |
| **Review findings**: reviewers add findings, fixers tick them, open test points become findings | card detail, *Review findings*; chip on the card | a few words per finding |
| **Since review**: files changed since the last review round | *Changes* → *Since review*; `board_review` for the reviewer | 0 |
| **Handover**: on restart, the agent learns its last note, open checklist items, files and findings | `board_start` result | 2–3 lines, only when the card had earlier work |
| **Finish and next**: `board_finish` with `next: true` starts the next card | board | 0 |
| **Waits for**: cards can depend on other cards; hover the chip to see the card | card chip | 0 |
| **Time in column**: the card footer shows how long it has been in its column, amber when long (Review 2 h, Blocked 1 h, In progress 6 h without an update) | card footer | 0 |
| **Blocking questions** come first and turn the inbox button red | inbox | 0 |
| **Readable questions**: agents write what they post in short lines and bullets with the point in bold; details, recommendations, options and test plans are shown as Markdown | inbox, card | 0 (a few lines in the skill) |
| **Cards that need you**: blocked, agent stopped, long in review, over budget | inbox, section *Cards* | 0 |
| **Decisions**: all answered questions of a project, searchable; *Copy as Markdown* or *Write DECISIONS.md* (only on click, never over a file the board did not write) | inbox → *All decisions*, ⌘K, Activity tab | 0 |
| **While you were away**: after 15 minutes or more away, a strip lists what finished, went to review, was sent back, blocked or stopped | under the header | 0 |
| **Day summary**: today per project as Markdown | ⌘K, or *Day summary* in the opened Finished bar | 0 |
| **Message to an agent** | *Message to Bob* in the card, or *Message* in the agents popover | one line when it arrives |
| **Pause / Continue**: the agent finishes its current step, then waits without tokens | agents popover | one line |
| **Token budgets** per card (edit form) and per project and day (Usage window): amber at 80 %, red at 100 % | card chip, Usage | one line when a budget is reached |

![Card detail with review findings, specification and changes](docs/screenshots/card-traces.jpg)

## Questions from agents

Agents push the questions they need answered to the board instead of only asking in the chat:
one at a time, or a whole list at once, for example from an `OPEN_QUESTIONS.md` with id,
description and recommendation.

![Inbox with a test plan and a formatted question: lists, a recommendation and options](docs/screenshots/questions.jpg)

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

The inbox opens as a window over the board. Use the buttons in its header to **dock it left or
right** (the board moves aside and stays usable, handy while you test) or to center it again. Drag
the header to place it anywhere and drag its edges to resize it; double-click the header to center
it. The inbox remembers its place. Test plans come first as one row each (**Start testing** opens
the card's User tests); questions follow in two columns.

**Attachments.** Drop screenshots or files on a question or test plan, paste a screenshot into the
comment field, or click **Attach**: up to 5 files, 10 MB each (PNG, JPG, GIF, WebP, PDF, txt, md,
log, json, csv). The answer the agent receives ends with
`Attached files (open them with Read): /path/to/project/.taskboard/attachments/…`, so the agent can
look at them. The files live in the project's `.taskboard/attachments/` folder, which ignores itself
in git; delete it whenever you like. Click an image to see it large.

**Notes to the project.** Not everything is a question an agent asked or a task: open the inbox's
**Notes** tab (or press `W` on the board) to leave a note or a question for the project, optionally
for one agent, with files if you like. An agent gets it when it finishes its current step (end of
its turn), with your next prompt, or while it waits in `board_wait`, never in the middle of a step:

```
The user left a note for this project on the taskboard (N-3): "The header looks off on Safari"
This is not a task card. Act on it when it fits: answer in your reply, change the work, or add a
card with board_add if it is real work.
```

The note then shows *received by Bob*. A note costs no tokens until it is delivered.

### More answer types (A2UI)

For questions that need more than one choice or free text, agents use
[A2UI](https://github.com/a2ui-project/a2ui) v1.0 messages with the **taskboard catalog**
([`plugins/taskboard/catalog/taskboard-catalog-v1.json`](plugins/taskboard/catalog/taskboard-catalog-v1.json)).
The catalog contains only prepared, high-level components: the agent sends one component per
question with its content, and the board renders it. That keeps agent messages about as small as
a plain question (no layout tokens), and anything outside the catalog is rejected with a clear
error.

![A2UI answer types: multiple choice, checklist, number, date, note](docs/screenshots/questions-a2ui.jpg)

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

![Compact plan-limit indicator in the header](docs/screenshots/header-limits.jpg)

Click the rings (or press `U`) for details: % left, reset time and pace ("on track", "ahead of pace",
"limit reached around 15:40 at this pace"), plus token usage and cost today, over 7 and 30 days,
per day, per model and for active sessions. The window follows the project picked in the header;
switch to **All projects** at the top to see everything. **Where these numbers come from** at the
bottom lists the session log folders, how many lines were counted and why others were skipped.

![Usage panel](docs/screenshots/usage.jpg)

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
  the session that asked, and remind agents to push their questions. While a board page is open,
  they also tell the board when an agent needs permission, finishes a turn or ends (for the pets
  and the chat window). With no board page open, these hooks stop after a single file check.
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
| `board_start`, `board_finish`, `board_update` | Claim with an assignee, finish with a note (`next: true` starts the next card), change status, findings, spec link, dependencies, budget |
| `board_review` | What a reviewer needs in one call: spec, checklist, open findings, files changed since the last review, tests |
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
| `TASKBOARD_CHAT_HOLD_SEC` | `300` | How long an agent waits for your reply in an open chat window after it finished a turn (30–600) |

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
- The board reads files only inside a project on the board: the spec section a card links to
  (`.md` / `.txt`, up to 300 KB), `git diff` for files the card changed, and attachments in the
  project's `.taskboard/attachments/`. It writes a file only when you click *Write DECISIONS.md* or
  attach a file, and never over a file it did not write.
- Attachments: only the board page can upload (custom header and same-origin `Origin` required),
  up to 10 MB a file, only images (checked by their content), PDF and plain UTF-8 text; SVG and
  HTML are refused. Files are served back with `nosniff` and a sandbox policy, so they can't run
  scripts.
- Agent chat: the board reads the session logs of Claude Code sessions that run in a project on
  the board, and no others; the browser never names a file. Sending a message, Release, and
  Allow once / Deny need the board page itself (custom header and our own `Origin`), so neither
  another website nor a local script can answer a permission prompt.
- The status-line setup backs up `~/.claude/settings.json` before changing it.

## Project layout

```
.claude-plugin/marketplace.json      marketplace definition (this repo is the marketplace)
plugins/taskboard/
  .claude-plugin/plugin.json         plugin manifest; starts server/mcp.js with every session
  server/mcp.js                      MCP server (stdio): wires protocol, tools and board together
  server/mcp/                        protocol.js (JSON-RPC), tools/ (one file per tool group),
                                     wait.js (board_wait), format/ (texts for the agent)
  server/lib/node/                   leader election, handover, HTTP API (http/routes/), live
                                     updates (SSE), git file lists, files written on click
  server/lib/board/                  board state; ops/ holds the operations by domain
                                     (tasks, questions, answers, notes, reports, …), a2ui.js the
                                     A2UI v1.0 messages and catalog validation
  server/lib/chat/                   agent pets and live chat: presence, session log reading, replies
  server/lib/usage/                  token usage from session logs, Usage API for plan limits
  server/lib/agents/                 agent adapters (claude.js), Claude process ↔ session, avatars
  server/lib/project/                attachments and git changes in project folders
  server/keeper.js                   keeps the board open for a while after the last session
  catalog/taskboard-catalog-v1.json  the A2UI component catalog (JSON Schema)
  ui/                                the board page: index.html (markup), css/ (styles by area),
                                     js/ (ES modules by area, main.js wires them; no build step)
  skills/taskboard/SKILL.md          how agents use the board
  commands/                          /kanban, /kanban-questions, /taskboard-limits
  hooks/                             task mirroring, answer delivery, question reminders,
                                     changed files and test results (trace.js), agent presence
                                     and permission answers (presence.js); shared code in lib/
  scripts/                           status-line bridge and its setup
CHANGELOG.md                         what changed in each version
docs/screenshots/                    images for this README
```

No build step and no dependencies: edit the files and restart your Claude sessions.

## License

[MIT](LICENSE) © 2026 Ragin-LundF

## Links
[![claude-taskboard on DevHunt](https://devhunt.org/badge/claude-taskboard.svg)](https://devhunt.org/tool/claude-taskboard)
