# Changelog

All notable changes to the Taskboard plugin. Board files stay compatible across versions.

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
