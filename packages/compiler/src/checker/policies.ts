// L024: policies may only test for declared roles.
import type { Name, PolicyDecl, PolicyExpr } from "../ast.ts";
import { listNames, replaceFix } from "./names.ts";
import { checkUnique, type Report, type Symbols } from "./symbols.ts";

export function checkPolicy(policy: PolicyDecl, symbols: Symbols, report: Report): void {
  checkExpr(policy.expr, symbols, report);
}

function checkExpr(expr: PolicyExpr, symbols: Symbols, report: Report): void {
  switch (expr.kind) {
    case "or":
    case "and":
      for (const operand of expr.operands) checkExpr(operand, symbols, report);
      break;
    case "not":
      checkExpr(expr.operand, symbols, report);
      break;
    case "role_in":
      checkUnique(expr.roles, "role", report);
      for (const role of expr.roles) checkRole(role, symbols, report);
      break;
    case "role_eq":
      checkRole(expr.role, symbols, report);
  }
}

function checkRole({ text, pos }: Name, { roles }: Symbols, report: Report): void {
  // Without any roles, L013 is the error to fix.
  if (roles.size === 0 || roles.has(text)) return;
  report(
    "L024",
    pos,
    `The role \`${text}\` is not in \`roles\``,
    replaceFix(text, roles, `Use ${listNames([...roles])}, or add \`${text}\` to \`roles\``),
  );
}
