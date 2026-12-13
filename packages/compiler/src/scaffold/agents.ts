// The files that tell a coding agent how to work in a project. They point to the manual instead of
// repeating it, so that it always fits the version of anankec.
const POINTER = `This is an Ananke project: the API is declared in \`ananke/\`, and the business logic is written in TypeScript in \`src/handlers/\`.

**Before you change anything, read the manual: \`pnpm exec anankec docs --agent\` prints ANANKE.md.** It has the syntax, a full example and the rules.

- What the project has: \`pnpm exec anankec describe --json\`
- Scaffolding: \`pnpm exec anankec add entity | endpoint | listener | module\`
- After every change: \`pnpm exec anankec check\`. Before you finish: \`pnpm verify\`
- An error code you do not know: \`pnpm exec anankec explain <code>\`
- Examples of common tasks: \`pnpm exec anankec docs\`
- \`generated/\`, \`MODULE.md\` and \`ananke.lock\` are only written by \`anankec\`. A change in \`ananke/contracts/\` needs the approval of a person
`;

const SKILL = `---
name: ananke
description: How to work in an Ananke project. Use it before adding or changing endpoints, entities, events, listeners, policies, modules or handlers, and when anankec reports an error.
---

Run \`pnpm exec anankec docs --agent\` and read the manual (ANANKE.md) that it prints. Then work as it says under "How to work".
`;

export const AGENT_FILES: ReadonlyMap<string, string> = new Map([
  ["AGENTS.md", `# Instructions for coding agents\n\n${POINTER}`],
  ["CLAUDE.md", `# Instructions for Claude Code\n\n${POINTER}`],
  [".claude/skills/ananke/SKILL.md", SKILL],
]);
