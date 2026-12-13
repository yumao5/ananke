import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import * as allTypes from "./apps/all-types/generated/types.ts";
import { createTestApp } from "./apps/invoicing/generated/testing.ts";
import * as invoicingTypes from "./apps/invoicing/generated/types.ts";

const JsonSchema = z.record(z.string(), z.json());
const ObjectSchema = z.object({
  properties: JsonSchema,
  required: z.array(z.string()).default([]),
});
const ErrorSchema = z.object({
  properties: z.object({ error: z.object({ enum: z.array(z.string()) }) }),
});
const Content = z.object({ "application/json": z.object({ schema: JsonSchema }) });
const Document = z.object({
  openapi: z.literal("3.1.0"),
  paths: z.record(
    z.string(),
    z.record(
      z.string(),
      z.object({
        operationId: z.string(),
        security: z.array(z.json()),
        parameters: z
          .array(
            z.object({
              name: z.string(),
              in: z.enum(["path", "query"]),
              required: z.boolean(),
              schema: JsonSchema.optional(),
              content: Content.optional(),
            }),
          )
          .default([]),
        requestBody: z.object({ required: z.boolean(), content: Content }).optional(),
        responses: z.record(z.string(), z.object({ content: Content })),
      }),
    ),
  ),
  components: z.object({ schemas: z.record(z.string(), JsonSchema) }),
});

function load(app: string) {
  const text = readFileSync(
    new URL(`./apps/${app}/generated/openapi.json`, import.meta.url),
    "utf8",
  );
  const document = Document.parse(JSON.parse(text));
  const operations = Object.entries(document.paths).flatMap(([path, methods]) =>
    Object.entries(methods).map(([method, operation]) => ({ path, method, ...operation })),
  );
  /** A validator for a schema of the document. */
  const validator = (schema: z.infer<typeof JsonSchema>) => {
    const whole = { ...schema, $defs: document.components.schemas };
    return z.fromJSONSchema(
      JSON.parse(JSON.stringify(whole).replaceAll("#/components/schemas/", "#/$defs/")),
    );
  };
  return { text, document, operations, validator };
}

describe.each([
  ["invoicing", invoicingTypes],
  ["all-types", allTypes],
])("%s", (name, types) => {
  const { text, document, operations } = load(name);
  const typeOf = (key: string) => Object.entries(types).find(([name]) => name === key)?.[1];

  test("every reference has a schema", () => {
    const names = [...text.matchAll(/"\$ref": "#\/components\/schemas\/(\w+)"/g)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(0);
    expect(Object.keys(document.components.schemas)).toEqual(expect.arrayContaining(names));
  });

  test("the schemas have the fields of the zod schemas", () => {
    for (const [key, schema] of Object.entries(document.components.schemas)) {
      const type = typeOf(key);
      if (!(type instanceof z.ZodObject)) continue;
      const { properties, required } = ObjectSchema.parse(schema);
      expect(Object.keys(properties)).toEqual(Object.keys(type.shape));
      expect(required).toEqual(Object.keys(type.shape));
    }
  });

  test("the parameters and the body have the fields of the input, in the right place", () => {
    for (const { operationId, path, method, parameters, requestBody } of operations) {
      const typeName = operationId.replace(/(?:^|_)(\w)/g, (_, letter: string) =>
        letter.toUpperCase(),
      );
      const input = typeOf(`${typeName}Input`);
      if (!(input instanceof z.ZodObject)) throw new Error(`No input of ${operationId}`);
      const body = ObjectSchema.parse(
        requestBody?.content["application/json"].schema ?? { properties: {} },
      );
      const fields = [...parameters.map((p) => p.name), ...Object.keys(body.properties)];
      expect(fields.toSorted()).toEqual(Object.keys(input.shape).toSorted());
      const required = [
        ...parameters.filter((p) => p.required).map((p) => p.name),
        ...body.required,
      ];
      const expected = Object.entries(input.shape)
        .filter(([, field]) => !field.safeParse(undefined).success)
        .map(([field]) => field);
      expect(required.toSorted()).toEqual(expected.toSorted());

      const inPath = parameters.filter((p) => p.in === "path").map((p) => p.name);
      expect(inPath.toSorted()).toEqual(
        [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? "").toSorted(),
      );
      if (method === "get" || method === "delete") expect(requestBody).toBeUndefined();
      else expect(parameters).toHaveLength(inPath.length);
    }
  });
});

test("errors are grouped by status, and a public endpoint needs no token", () => {
  const { operations, text } = load("invoicing");
  const operation = (id: string) => operations.find(({ operationId }) => operationId === id);
  const errors = (id: string) =>
    Object.entries(operation(id)?.responses ?? {}).flatMap(([status, { content }]) => {
      const error = ErrorSchema.safeParse(content["application/json"].schema);
      return error.success ? [`${status} ${error.data.properties.error.enum.join(" ")}`] : [];
    });
  expect(errors("send_invoice")).toEqual([
    "401 NotAuthenticated",
    "403 Forbidden",
    "404 NotFound",
    "409 Conflict AlreadySent",
    "422 InvalidInput",
    "500 Internal",
  ]);
  expect(errors("list_plans")).not.toContain("401 NotAuthenticated");
  expect(operation("list_plans")?.security).toEqual([]);
  expect(operation("send_invoice")?.security).toEqual([{ bearer: [] }]);
  expect(text).toContain('"bearer"');
});

test("real answers match the described responses", async () => {
  const { operations, validator } = load("invoicing");
  const app = await createTestApp();
  const { users, rows } = await app.createTenant();
  const id = rows.Invoice.id;
  const calls = [
    await app.call("send_invoice", users.Owner, { id }).then((r) => ["send_invoice", r] as const),
    await app.call("send_invoice", users.Owner, { id }).then((r) => ["send_invoice", r] as const),
    await app.call("send_invoice", users.Member, { id }).then((r) => ["send_invoice", r] as const),
    await app.call("send_invoice", users.Owner, {}).then((r) => ["send_invoice", r] as const),
    await app.call("list_plans", null).then((r) => ["list_plans", r] as const),
  ];
  expect(calls.map(([, { status }]) => status)).toEqual([200, 409, 403, 422, 200]);
  for (const [name, { status, body }] of calls) {
    const operation = operations.find(({ operationId }) => operationId === name);
    const schema = operation?.responses[String(status)]?.content["application/json"].schema;
    const parsed = validator(schema ?? { type: "null" }).safeParse(body);
    expect(parsed.error?.issues ?? []).toEqual([]);
    // The validator does check something.
    expect(validator(schema ?? {}).safeParse({ error: "Other" }).success).toBe(false);
  }
});
