# Changelog

All notable changes to the Taskboard plugin. Board files stay compatible across versions.

## 1.23.1

- **Move the agent pets.** Drag the pets anywhere, so they don't cover buttons. The board
  remembers the place and keeps them inside the window when it gets smaller. A click on a pet
  still opens the chat; double-click the free space between the pets to put them back in the
  bottom right corner.

## 1.23.0

- **Agent pets.** Every running Claude Code session in a project on the board shows as a small
  animated pet in the bottom right corner, made from the agent's own avatar. It bobs while the
  agent works, hops with a "!" when it needs your permission or input, shows a check when it
  finished its turn, and dozes when it has been idle for a while. Hover for what it does right now
  ("Bash Run tests"). Collapse the pets to a dot with the arrow.
- **Live chat window.** Click a pet (or **Chat** in the agents popover, **Open chat** in a card's
  details, the command palette, or the `C` key) to see the session's conversation live: your
  prompts, the agent's replies, and its tool calls as one line each. The window works like the
  Inbox: move it, resize it, dock it left or right. Inbox and chat can be open at the same time.
  It reads Claude Code's local session log, so it uses no tokens.
- **Write to the agent.** What happens to your message depends on what the agent does, and the
  window says so: while it works, it arrives after its next step. When it finishes a turn while
  the chat window is open, it waits up to 5 minutes for your reply there and continues with it
  (close the window or click **Release** to let it go). When it already waits at its prompt,
  nothing from the board gets in: your message arrives with your next prompt in the terminal.
- **Answer permission prompts from the board.** Turn on "Answer permission prompts here" in the
  chat window. While it is open, a permission prompt waits up to 60 seconds for **Allow once** or
  **Deny** there, then shows in the terminal as usual. Off by default, never permanent rules.
- Notifications when an agent needs you or finishes its turn (bell settings "waits for you" and
  "stopped"), and the tab title counts agents that need you.
- Session reading and hooks sit behind a small agent adapter (Claude Code today), so other agent
  types can be added later without changing the board.
- No new agent tools and no skill change: the tool list stays the same size. The new hooks only
  run while a board page is open, and the permission hook only while you switched it on.
- **Code in small files.** The MCP server, the board server and the board operations were split
  from three large files into packages of small files, one topic each (MCP protocol and one file
  per tool group, HTTP routes, leader election, board operations by domain, chat, usage). The board
  page was split too: markup in `ui/index.html`, styles in `ui/css/`, script as ES modules in
  `ui/js/` (still no build step). Nothing you or the agents see changes: same tools (the tool list
  is byte for byte the same, so no extra tokens), same page, same HTTP API and security, same
  board.json. Makes the plugin easier to maintain, and an agent working on it reads only the part
  it needs.
- Fixed: agent pets and the chat did not show at all while a card was in progress without a work
  history (template parent cards, cards you dragged to In progress).

## 1.22.0

- **Readable questions.** The skill now tells agents to format everything they post to the board:
  the point in bold first, then short lines or bullets instead of one long paragraph.
- Recommendations in questions are shown as Markdown too (lists, bold, code, line breaks), like the
  details and card descriptions already were. Line breaks in option descriptions and test plan hints
  are kept. Same safe renderer: text is escaped first.

## 1.21.0

- **Assign cards yourself.** In a card's details, **Assigned to → Change** opens a picker with you,
  the agents of the project (`.claude/agents/`), your own agents (`~/.claude/agents/`) and names
  already used on the board. Pick one or more, or type any name. It saves right away.
- **Agents keep your choice.** An agent can't change an assignment you set. When it asks for its
  next card (`board_finish` with `next`), it takes the cards you gave it first, then unassigned
  cards, and never cards you gave to someone else. Cards assigned to you are left alone: an agent
  that tries to start one is told to leave it to you. **Clear** hands a card back to the agents.
- Nothing starts an agent: the assignment is a label the agents respect.
- Cards show up to three avatars, the first name and "+2", and a small lock when you set them.
  The edit form no longer has the free text assignee field.
- **Agents can close questions and test plans when you tell them to.** Say in the chat "run the
  test plan yourself" (or "answer Q-7 with …"): the agent reads the numbered checks, runs them,
  records which passed with a comment, and closes the test plan on the board. Open points become
  findings on the card, as with your own results. The board shows "Tested by Bob" or "closed by
  Bob" instead of your name, and **Change** lets you correct it. A result you already sent is kept
  when an agent records the test again.
- **File conflict warning.** When two agents change the same file within an hour, both cards get a
  red *file conflict* chip, the inbox lists it under Cards, you get a notification, and the second
  agent gets one line asking it to agree with the other before it goes on.
- **Workflow templates.** **+** in To do has a template choice: *Feature* (spec → UX review →
  build → review) and *Bug fix* (fix → review). Pick who does each step; the board creates a parent
  card with assigned subtasks that wait for each other. Your own templates go in
  `~/.claude/taskboard/templates.json`.
- **Plan approval** (per project, off by default). An agent's new plan waits in To do with a *plan*
  chip until you approve it in the inbox. Edit or delete cards first if you like; Reject discards
  them and sends your comment to the agent.
- **Gate before Review** (per project, on by default). An agent can move a card to Review only with
  its checklist done, its last test run not failed and no open findings. Otherwise it gets one line
  naming what is missing. You can still move cards by hand.
- **Reports** (`R` or ⌘K): a **Timeline** with one lane per agent for the day (working, waiting for
  you, blocked), **Insights** (cards sent back most, files with most findings, time in Review,
  tokens per finished card, finished per day), and **Release**: group finished cards under a
  version and get a changelog and test plan draft to copy, or write it to
  `.taskboard/releases/<version>.md`. The board never writes your own CHANGELOG. Finished cards show
  *committed* once a git commit touches their files. The project rules are switched there too.
- Tool text grew by about 60 tokens (`board_answers` got `close`); the skill got a few short lines.

## 1.20.0

- **Attach files to answers.** Drop screenshots or files on a question, paste a screenshot into the
  comment field, or click **Attach**. Works for questions, test results and notes: up to 5 files,
  10 MB each (images, PDF, text and logs). The agent gets the file paths with your answer and opens
  the files with Read. Files are kept in the project in `.taskboard/attachments/`, which stays out
  of git by itself.
- **Notes to the project.** A new **Notes** tab in the inbox (or `W` on the board) lets you leave a
  note or a question that is not a task, optionally for one agent. An agent picks it up when it
  finishes its current step or with your next prompt, never in the middle of a step. The note then
  shows who received it. Notes cost no tokens until they are delivered.
- **Inbox as a window.** Dock the inbox to the left or right (the board moves aside and stays
  usable), drag it by its header to place it anywhere, resize it by its edges, or center it again
  (double-click the header). The inbox remembers where it was. Other panels stay centered; phones
  keep the bottom sheet.
- No tool or skill text grew.

## 1.19.0

- **Questions for later.** *For later* on a question (key `L` in *One by one*) moves it to a new
  **Later** tab in the inbox, so questions that need more thought stop crowding the current work.
  Parked questions do not count in the inbox number, the tab title, the red blocking state or
  *While you were away*, and the card shows no question chip for them.
- **Back to inbox** moves a parked question back. You can also answer it straight from the *Later*
  tab; the agent gets the answer the usual way.
- The asking agent gets one short line, once: the question is parked, do not wait for it. A
  `board_wait` or `board_ask` that waits only for that question returns right away. No tool or
  skill text grew.

## 1.18.1

- **Changes lists every file again.** The card's *Changes* box missed files when the agent also kept
  its own todo list (those todo items are cards in progress too and took the files), or when the card
  was started by another session. Files now go to the card the work is for.
- The board also asks git which files changed since the card's work began, so files changed by shell
  commands, formatters or other agent runners show up too. This runs in the board, not in the agent,
  and costs no tokens. It works when one card is in progress in the project; with several, the hook
  still records each agent's own edits.
- Edits an agent makes in its own git worktree of the project (as agent runners such as Orca do)
  count for the project's card, and *Diff* shows them from that worktree.

## 1.18.0

Staying on track on long, multi-agent work. Everything is worked out locally; agents get at most one
line where noted. The agent tools grow by about 210 tokens.

**For the analyst**
- **Spec link** on a card (`spec: "docs/spec.md#section"`): the card shows that section, collapsed
  when long. The agent gets the link, never the text.
- **Decisions**: all answered questions of a project in one window, searchable and filterable by
  card; *Copy as Markdown* or *Write DECISIONS.md* (only on click; a DECISIONS.md the board did not
  write is never replaced, you can pick another name).
- **Blocking questions** (`blocking: true`) come first in the inbox and turn the inbox button red.
- **Changed during work**: a chip when a question about the card was answered after work began.

**For builder and reviewer**
- **Changed files and test results** are recorded by a hook while a card is in progress (no tokens):
  the card detail lists the files with a **Diff** against the last commit, the card shows ✓ or ✗.
- **Review findings** (`findings`, `fixed`, `by` on `board_update`) as a checklist in the card;
  open test points become findings; checklist items named in a finding (`#3`) are marked.
- **Since review** filter and `board_review`: the files changed since the last review round, open
  findings, checklist, spec and tests in one call.
- **Handover**: `board_start` tells a restarted agent its last note, open checklist items, files and
  findings (only when the card had earlier work).
- **Finish and next**: `board_finish` with `next: true` starts the next card of the project.
- **Waits for**: cards can depend on other cards (`dependsOn`); hover the chip to light up the card.

**For you**
- **Time in the column** in the card footer, amber when a card sits long (Review 2 h, Blocked 1 h,
  In progress 6 h without an update).
- **Cards that need you** in the inbox (section and filter *Cards*): blocked, agent stopped, long in
  review, over budget. The inbox count includes them.
- **While you were away**: after 15 minutes or more away (also after a reload), a strip lists what
  finished, went to review, was sent back, blocked or stopped, and new questions.
- **Day summary** as Markdown per project: ⌘K or *Day summary* in the opened Finished bar.
- **Message to an agent**: in the card (*Message to Bob*) or the agents popover. It arrives with the
  agent's next step.
- **Pause / Continue** per agent in the agents popover: the agent finishes its current step and
  waits in `board_wait` without tokens until you continue.
- **Token budgets** per card (edit form) and per project and day (Usage window): chips turn amber at
  80 % and red at 100 %; at 100 % the agent gets one line asking it to check with you.
- Cards show at most two extra chips, by priority, so the board stays calm.

## 1.17.0

- **Remove a project** from the board: in the project switcher, hover a project and click the bin
  icon, or use ⌘K → *Remove … from the board* for the current project. A confirmation shows what
  goes (open, finished and archived cards, questions) before anything is deleted. Only board data is
  removed, never files; a project comes back when an agent uses the board there again.
- The project switcher marks projects whose folder no longer exists (*folder not found*), so old
  projects are easy to spot.

## 1.16.2

- Test plans are named by their own round: the second plan is *round 2*, even when the card went
  back from review in between.

## 1.16.1

- **Usage** and the **archive** have their own *This project / All projects* switch. Both follow the
  project picked in the header, which is easy to miss with the new project switcher; an empty
  project archive now says how many cards other projects have.
- **Where these numbers come from** at the bottom of the usage window: the session log folders the
  board reads, how many files and lines, how many were counted, and why lines were skipped.
  The window warns when today's logs changed but nothing from today was counted.
- The usage reader also accepts log lines that carry usage, model or time outside `message`.
- The archive, the usage window and ⌘K name the board file and data folder the board server uses.
- **Archived N** in the Finished bar opens the archive again with one click (it was only in ⌘K
  in 1.16.0).
- The usage window shows *Reading the session logs…* while the board reads the logs after a
  restart or an update, instead of zeros that looked like real numbers.

## 1.16.0

A new design: dark glass over a black ground, more room for the work that is still to do.

- **Project switcher** instead of project tabs: `P` or the button in the header, type to search,
  ↑ ↓ and Enter, ☆ pins a project to the top, recent projects follow. Shows open questions per
  project and a badge for questions in other projects.
- **Finished bar** at the bottom instead of a Finished column: the latest finished cards in one
  line, `D` or ˄ opens all of them grouped by day. Drag a card onto it to finish it, drag it back to
  reopen it. Archive from there (all, or the ticked ones).
- **Empty columns shrink** to a thin strip, so busy columns get the width.
- **Inbox as a window** of fixed size over the board instead of a side panel. Test plans and
  questions have their own sections (tests one per row, questions in two columns) and a filter
  *All / Questions / Tests* with counts.
- **Card details in a large window** with tabs: *Overview* (note, description, subtasks, questions,
  decisions, facts, test summary, work sessions), *User tests* and *Activity*. Status buttons at the
  top move the card.
- **User tests**: **Pass** / **Open** per point, one tab per round, a progress bar and a hint for
  points not checked yet (still sent as open). Cards show `tests 3/5`.
- **Agents in the header**: their avatars with a status dot; click for details and to filter by
  agent.
- **Header counter**: cards finished today, the last 7 days and the day streak (counted locally).
- **Small screens**: columns scroll sideways on narrow windows; on a phone one column at a time
  with tabs, windows open as bottom sheets.
- The version sits under the title with a live dot, and at the top of ⌘K with the server version.
- Cards that an agent works on now show a thin moving light on their top edge.

## 1.15.2

- Agent avatars: `displayName:` and `aliases:` in agent files, SVGs up to 5 MB, comments after the
  path, and ⌘K → *Check agent avatars* with the reason when one is missing.

## 1.15.1

- Test plans show inside the card under *User tests*.

## 1.15.0

- Test plans for user reviews: agents send short checks with the card, you tick what works and
  comment the rest; the agent gets one line back.

## 1.14.0

- Review column and rework tracking: cards sent back from review or reopened get a rework badge
  and their findings.

## 1.13.0

- Checklists update themselves: ticked on finish (except the ones named as not met), tickable by
  agents with `check` and by you in the card.

## 1.12.0

- New board design: agent bar, inbox panel, card details with Markdown, command palette.

## 1.11.0

- Notifications, *Accept all recommendations*, card editing, *agent stopped* and tokens per card;
  smaller tool footprint.

## 1.10.1

- A send button on Accept / Reject questions.

## 1.10.0

- Agent avatars from `avatar:` in agent definitions.

## 1.9.0

- Answer while no agent runs, and let waiting agents continue on their own (`board_wait`).

## 1.8.3

- Usage API tries every stored login; no made-up numbers from stale limits.

## 1.8.2

- The board version next to the title.

## 1.8.1

- Shows how old the plan limits are and when their source fails.

## 1.8.0

- A2UI v1.0 questions with the taskboard catalog.

## 1.7.3

- Picked-up answers always leave the waiting list.

## 1.7.2

- Questions are never lost or asked again after session restarts.

## 1.7.1

- Outlined answer options and decision buttons.

## 1.7.0

- Answers arrive right after the agent's next tool call.

## 1.6.0

- First version as a Claude Code marketplace.
