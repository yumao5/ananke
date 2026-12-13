// AST of an .ananke file. Every node carries the position of its first token.
//
// The parser accepts some invalid programs on purpose so that the checker can report them with a specific
// code: an entity without a scope (L010), an endpoint without access (L020) or with both kinds of
// access (L025), unknown types (L002) and unknown side effects (L027).
import type { Position } from "./diagnostics.ts";

export type Name = { text: string; pos: Position };

export type SourceFile = { file: string; declarations: Declaration[] };

export type Declaration =
  | RolesDecl
  | EntityDecl
  | EventDecl
  | PolicyDecl
  | EndpointDecl
  | ListenerDecl;

export type RolesDecl = { kind: "roles"; pos: Position; roles: Name[] };

export type EntityScope = "tenant_scoped" | "global";

export type EntityDecl = {
  kind: "entity";
  pos: Position;
  name: Name;
  scope: EntityScope | null;
  fields: EntityField[];
};

export type Field = { name: Name; type: TypeNode };
export type EntityField = Field & { attributes: Attribute[] };

export type Attribute =
  | { kind: "unique"; pos: Position }
  | { kind: "index"; pos: Position }
  | { kind: "default"; pos: Position; value: Literal };

/** Numbers keep their source text so no precision is lost. */
export type Literal =
  | { kind: "integer"; pos: Position; text: string }
  | { kind: "decimal"; pos: Position; text: string }
  | { kind: "string"; pos: Position; value: string }
  | { kind: "boolean"; pos: Position; value: boolean }
  | { kind: "tag"; pos: Position; name: string };

/** `ref` is `Name` or `Name<Arg>`; whether the name exists and takes an argument is checked later. */
export type TypeNode =
  | { kind: "ref"; pos: Position; name: string; arg: TypeNode | null }
  | { kind: "union"; pos: Position; tags: Name[] };

export type EventDecl = { kind: "event"; pos: Position; name: Name; fields: Field[] };

export type PolicyDecl = { kind: "policy"; pos: Position; name: Name; expr: PolicyExpr };

export type PolicyExpr =
  | { kind: "or"; pos: Position; operands: PolicyExpr[] }
  | { kind: "and"; pos: Position; operands: PolicyExpr[] }
  | { kind: "not"; pos: Position; operand: PolicyExpr }
  | { kind: "role_in"; pos: Position; roles: Name[] }
  | { kind: "role_eq"; pos: Position; role: Name };

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type PathParam = Name;
export type HttpPath = { text: string; pos: Position; params: PathParam[] };

export type EndpointDecl = {
  kind: "endpoint";
  pos: Position;
  name: Name;
  method: HttpMethod;
  path: HttpPath;
  policy: Name | null;
  /** Position of the `public` clause, or null when there is none. */
  public: Position | null;
  input: Field[] | null;
  output: TypeNode;
  errors: Name[];
  uses: Name[];
  emits: Name[];
};

export type ListenerDecl = {
  kind: "listener";
  pos: Position;
  name: Name;
  event: Name;
  uses: Name[];
};
