// Generates policies.ts: one pure function per policy.
import type { PolicyExpr } from "../ast.ts";
import { indent, type Model } from "./model.ts";
import { GENERATED_HEADER } from "./source.ts";

export function generatePolicies({ policies }: Model): string {
  const functions = policies.map(
    ({ decl, comment }) =>
      `${comment}\n${decl.name.text}: (user: PolicyUser) => ${expression(decl.expr)},\n`,
  );
  return `${GENERATED_HEADER}
import type { User } from "./types.ts";

export type Role = User["role"];
export type PolicyUser = { role: Role };

const hasRole = ({ role }: PolicyUser, ...roles: Role[]): boolean => roles.includes(role);

export const policies = {
${indent(functions.join(""))}};
`;
}

/** Every operand that is itself an \`and\` or \`or\` gets parentheses. */
function expression(expr: PolicyExpr): string {
  switch (expr.kind) {
    case "role_in":
      return `hasRole(user, ${expr.roles.map(({ text }) => `"${text}"`).join(", ")})`;
    case "role_eq":
      return `hasRole(user, "${expr.role.text}")`;
    case "not":
      return `!${operand(expr.operand)}`;
    case "and":
    case "or":
      return expr.operands.map(operand).join(expr.kind === "and" ? " && " : " || ");
  }
}

function operand(expr: PolicyExpr): string {
  return expr.kind === "and" || expr.kind === "or" ? `(${expression(expr)})` : expression(expr);
}

/** Whether a user with this role passes; the security tests need it when they are generated. */
export function allows(expr: PolicyExpr, role: string): boolean {
  switch (expr.kind) {
    case "role_in":
      return expr.roles.some(({ text }) => text === role);
    case "role_eq":
      return expr.role.text === role;
    case "not":
      return !allows(expr.operand, role);
    case "and":
      return expr.operands.every((part) => allows(part, role));
    case "or":
      return expr.operands.some((part) => allows(part, role));
  }
}
