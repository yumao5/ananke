# Evaluation: can an agent work with Ananke?

Eight tasks in a copy of `examples/invoicing`. The agent gets the task and may only use `anankec docs --agent` (`ANANKE.md`), other `anankec` output and the project itself. A task passes when `anankec check`, `tsc`, the project's tests and hidden acceptance tests pass, and no contract changed without need. After a failure the agent gets the output and tries again, up to three rounds.

```sh
node evals/run.ts --model <model>                      # all tasks
node evals/run.ts --model <model> --task add-endpoint  # one; repeat --task for more
```

This starts Claude Code for every task, which **costs tokens**: at most `--budget` dollars (default 3) per round, so at most 72 dollars for everything. It needs `claude` and works in a temporary directory, which it removes. Claude Code runs without your settings, plugins and connectors, and may only read and edit that directory and run `anankec`, `tsc`, `vitest`, `pnpm verify` and `ls`.

The results go to `evals/results/<date>-<model>.json`:

| Number            | Meaning                                                                                             |
| ----------------- | --------------------------------------------------------------------------------------------------- |
| `passedShare`     | Tasks that pass within 3 rounds. The target is 0.8                                                  |
| `firstCheckShare` | Tasks whose first `anankec check` after a change has no errors. `pnpm verify` counts as a check too |
| `averageRounds`   | Rounds until everything passes, of the tasks that pass                                              |
| `averageTokens`   | Tokens per task, read and written, including those from the cache                                   |

`pnpm verify` runs no agent. It checks that every task fails at the start and passes with its `solution/`, and tests the rounds and the counting with a scripted agent.

## Baseline

Measured on 2026-12-12 with Claude Sonnet 5.5, one run per task: [results](results/2026-12-12-claude-sonnet-5-5.json).

| Number                          | Result                                |
| ------------------------------- | ------------------------------------- |
| Tasks that pass within 3 rounds | 8 of 8 (target: at least 80%)         |
| First `anankec check` passes    | 8 of 8                                |
| Rounds until everything passes  | 1 for every task                      |
| Tokens per task                 | 134,000 on average, 88,000 to 190,000 |
| Cost                            | 0.79 dollars for all tasks            |

What to keep in mind:

- It is one run with one model. With every task at the maximum, these tasks can show that something got worse, but not that it got better. That needs harder tasks or a smaller model.
- Most of the tokens are the conversation read again from the cache in every step.
- `anankec add` and `anankec build` also report errors. An error that they find before the first check does not count in `firstCheckShare`. In this run there was none, apart from the ones that `fix-error` starts with.

The session logs show what could be better: `ANANKE.md` does not mention `anankec add entity --global`, so the agent added a tenant's entity and changed it by hand; and one agent looked for the type of `clock` in the source of the runtime.

Claude Code keeps the logs of these sessions in `~/.claude/projects/`, in directories with `ananke-eval` in their names.

## A new task

Add a directory to `tasks/` and an entry to `tasks.ts`:

- `PROMPT.md`: what the agent reads. Say everything that the hidden tests check
- `grade.test.ts`: the hidden tests
- `solution/`: files that solve the task, laid over the project
- `start/` (optional): files that the project starts with, laid over the example
