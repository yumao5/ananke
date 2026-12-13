// Generates modules.ts: the tables that ctx.db has in each module, from ananke.modules.yaml.
import { MODULES_FILE } from "../modules.ts";
import type { Model } from "./model.ts";
import { tableConst } from "./naming.ts";
import { GENERATED_HEADER } from "./source.ts";

export type TableAccess = { table: string; access: "read" | "write" };

/** The tables a module can use. A public endpoint has no tenant, so only global entities. */
export function tablesOf(module: string, isPublic: boolean, model: Model): TableAccess[] {
  const config = model.modules.find(({ name }) => name.text === module);
  const owns = (entity: string) => config?.owns.some(({ text }) => text === entity) === true;
  const consumes = (entity: string) =>
    config?.consumes.some(({ text }) => text === entity) === true;
  // Every module can read its tenant and its users.
  const builtIn: TableAccess[] = [
    { table: tableConst("Tenant"), access: "read" },
    { table: tableConst("User"), access: owns("User") ? "write" : "read" },
  ];
  const declared = model.entities.flatMap(({ decl: { name, scope } }): TableAccess[] => {
    if (isPublic && scope !== "global") return [];
    const table = tableConst(name.text);
    if (owns(name.text)) return [{ table, access: "write" }];
    return consumes(name.text) ? [{ table, access: "read" }] : [];
  });
  return isPublic ? declared : [...builtIn, ...declared];
}

export function generateModules(model: Model): string {
  // A module that is not in the file can still read its tenant and users.
  const used = [...model.endpoints, ...model.listeners].map(({ module }) => module);
  const names = [...new Set([...model.modules.map(({ name }) => name.text), ...used])];
  const tables = (isPublic: boolean) =>
    names
      .map((name) => {
        const entries = tablesOf(name, isPublic, model).map(
          ({ table, access }) =>
            `    ${table}: ${access === "read" ? `readOnly(schema.${table})` : `schema.${table}`},\n`,
        );
        return `  ${JSON.stringify(name)}: {${entries.length === 0 ? "" : `\n${entries.join("")}  `}},\n`;
      })
      .join("");
  return `${GENERATED_HEADER}
// from ${MODULES_FILE}
import { readOnly } from "@anankejs/runtime/server";
import * as schema from "./schema.ts";

/** The tables on \`ctx.db\` in each module. Entities of other modules are read-only. */
export const tenantDb = {
${tables(false)}};

/** The same for public endpoints, which have no tenant and therefore only global entities. */
export const publicDb = {
${tables(true)}};
`;
}

/** `tenantDb.billing`, also for names such as `stock-keeping`. */
export function databaseOf(module: string, isPublic: boolean): string {
  const member = /^\w+$/.test(module) ? `.${module}` : `[${JSON.stringify(module)}]`;
  return `${isPublic ? "publicDb" : "tenantDb"}${member}`;
}
