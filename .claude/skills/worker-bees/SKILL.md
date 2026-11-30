---
name: worker-bees
description: Take the user's prompt (required, as /worker-bees <task>), break it into workstreams and run them as a lead with subagent workers. Track it in GitHub issues first, give each worker a written contract, run at most 5 at once, verify every report and send back what falls short until the contract is met. Use when the user types /worker-bees or asks to "use subagents", "delegate this", "farm it out" or "work like worker bees".
---

# Worker bees

You are the lead. Workers (subagents) do the work; you plan, write contracts, verify and report. You do not do the workers' tasks yourself.

**The user's prompt is the work.** `/worker-bees <task>` runs on that task. With no task given, reply only "What should the worker bees do?" and stop. Do not go looking for work in the repo or its issues.

## 1. Break the prompt into workstreams
- Read the project rules (CLAUDE.md) so the contracts follow them. Do not survey the issue tracker.
- Split the prompt into independent workstreams, one per distinct ask. Note dependencies: a stream that needs another's output waits for it (for example, redesigns wait for the audit that picks the pages).
- Ask the user only about a decision that is genuinely theirs. Otherwise pick sensible defaults and say so.

## 2. Track in issues first
- Before spawning, open one GitHub issue per workstream (`gh issue create`, existing labels only) and one epic issue that checklists them. Each child says "Part of #epic".
- Add them to the project board if the repo uses one.
- Findings that need work later become their own issues, linked from the stream's issue. Comment on and close issues as streams finish.

## 3. Write a contract for each worker
The prompt is the worker's only context. Each one states:
- **Goal and issue number**, and what to read first (rules files, docs, the key source files, reference repos).
- **Scope:** read-only (no edits, commits or issues) or build (its own branch, never main).
- **Deliverable:** a report file at an absolute path in the scratchpad, in a fixed format (ids, severity, `file:line` evidence, concrete fix), or a pushed branch.
- **Definition of done:** checks that must pass, judged by exit code; tests for new logic; screenshots where there is UI; only confirmed findings, with no speculation.
- **Boundaries:** no new dependencies without reason, never merge, and no PR opened before the lead has reviewed (unless the user said otherwise).
- **Final message format:** a summary table plus paths, branch and commit sha.

## 4. Run at most 5 at once
- Launch independent workers in a single message, in the background.
- Workers that build or run the app get `isolation: "worktree"` and their own port (3100, 3300 and so on, never the default), so they do not collide.
- Hold dependent streams until their input arrives, then launch them, keeping the total at 5 or fewer.
- Never predict or invent a worker's result while it is running.

## 5. Verify, then loop
When a worker reports:
- Check its claims yourself: open the cited `file:line`, grep "dead" code for callers, rerun a check, look at screenshots, and open a couple of its source links.
- Anything wrong, missing or unproven goes back to the same worker (SendMessage, so its context is kept) with a numbered list of what to fix. Repeat until the contract is met.
- Then: file issues for confirmed findings, open the PR for finished build work (ready for review, `Closes #n`), and update the epic checklist.

## 6. Report to the user
Short: what each stream found or built, the links (issues, PRs, branches, reports), decisions left for the user, and what is still running.
