// The files an application's author fills in: a handler and a business test for each endpoint and
// listener. They are only written when they do not exist.
import type { EndpointDecl, ListenerDecl } from "../ast.ts";
import type { Handled, Model } from "./model.ts";
import { typeName } from "./naming.ts";

/** Contents by path relative to the project root. */
export function generateStubs({ endpoints, listeners }: Model): Map<string, string> {
  return new Map(
    [...endpoints, ...listeners].flatMap((handled) => [
      [`${handled.path}.ts`, handlerStub(handled)],
      [`${handled.path}.test.ts`, testStub(handled)],
    ]),
  );
}

function handlerStub({ decl, comment, path }: Handled<EndpointDecl | ListenerDecl>): string {
  const name = decl.name.text;
  const type = `${typeName(name)}Handler`;
  const parameters = decl.kind === "endpoint" ? "(input, ctx)" : "(event, ctx)";
  return `${comment}
import type { ${type} } from "${toRoot(path)}generated/context.ts";

// Takes ${parameters}; their types are in generated/context.ts.
const handler: ${type} = async () => {
  throw new Error("${name} is not implemented");
};

export default handler;
`;
}

function testStub({ decl, path }: Handled<EndpointDecl | ListenerDecl>): string {
  const name = decl.name.text;
  const call =
    decl.kind === "endpoint"
      ? `const { status, body } = await app.call("${name}", ${decl.public === null ? "tenant.users.<Role>" : "null"}, { ...input });`
      : `await app.emit("${decl.event.text}", tenant.users.<Role>, { ...payload });`;
  return `import { describe, test } from "vitest";

// Replace the todo with real tests. With createTestApp from ${toRoot(path)}generated/testing.ts:
//   const app = await createTestApp();
//   const tenant = await app.createTenant(); // tenant.rows has one row of every entity
//   ${call}
describe("${name}", () => {
  test.todo("does what the business needs");
});
`;
}

/** \`../../../\` for src/handlers/billing/x */
function toRoot(path: string): string {
  return "../".repeat(path.split("/").length - 1);
}
