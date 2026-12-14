// Recursive-descent parser for .ananke files. Every problem it reports is L001.
//
// Recovery: a problem the parser can see past is reported and parsing continues in place. Anything
// else throws `Bail`, which is caught at the nearest field, clause or declaration; tokens are then
// skipped to the next place one of those can start.
import type {
  Attribute,
  Declaration,
  EndpointDecl,
  EntityField,
  EntityScope,
  Field,
  HttpMethod,
  HttpPath,
  Literal,
  Name,
  PolicyExpr,
  SourceFile,
  TypeNode,
} from "./ast.ts";
import type { Diagnostic, Position } from "./diagnostics.ts";
import { KEYWORDS, lex, type SyntaxProblem, type Token } from "./lexer.ts";

export type ParseResult = {
  /** Holds only what could be parsed; it is complete only when `diagnostics` is empty. */
  ast: SourceFile;
  diagnostics: Diagnostic[];
};

class Bail extends Error {}

const DECLARATIONS = ["roles", "entity", "event", "policy", "endpoint", "listener"];
const CLAUSES = ["policy", "public", "input", "output", "errors", "uses", "emits"] as const;
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

type ClauseKeyword = (typeof CLAUSES)[number];
/** Where a declaration starts and its name, to fill in `symbol` on the diagnostics. */
type DeclarationSymbol = { offset: number; name: string };
type Clause = { keyword: ClauseKeyword; token: Token; text: string };

/** Parses one file. `file` is only used to label the AST and the diagnostics. */
export function parse(source: string, file: string): ParseResult {
  return new Parser(source, file).parseFile();
}

class Parser {
  private readonly source: string;
  private readonly file: string;
  private readonly tokens: Token[];
  private readonly lexProblems: SyntaxProblem[];
  private readonly problems: (SyntaxProblem & { symbol: DeclarationSymbol | undefined })[] = [];
  private readonly symbols: DeclarationSymbol[] = [];
  private readonly unexpectedAt = new Set<number>();
  private index = 0;

  constructor(source: string, file: string) {
    const { tokens, problems } = lex(source);
    this.source = source;
    this.file = file;
    this.tokens = tokens;
    this.lexProblems = problems;
  }

  parseFile(): ParseResult {
    const declarations: Declaration[] = [];
    while (this.peek().kind !== "eof") {
      const start = this.peek();
      const symbol = { offset: start.start, name: start.text };
      this.symbols.push(symbol);
      try {
        const declaration = this.parseDeclaration(symbol);
        if (declaration !== null) declarations.push(declaration);
      } catch (error) {
        if (!(error instanceof Bail)) throw error;
        if (this.peek() === start) this.next();
        this.skipUntil(() => this.atDeclaration());
      }
    }
    return { ast: { file: this.file, declarations }, diagnostics: this.diagnostics() };
  }

  private diagnostics(): Diagnostic[] {
    const lexProblems = this.lexProblems.map((problem) => ({
      ...problem,
      symbol: this.symbols.findLast((symbol) => symbol.offset <= problem.offset),
    }));
    return [...lexProblems, ...this.problems]
      .toSorted((a, b) => a.offset - b.offset)
      .map(({ pos, symbol, message, fix }) => ({
        code: "L001",
        severity: "error",
        file: this.file,
        line: pos.line,
        col: pos.col,
        symbol: symbol?.name ?? "",
        message,
        fix,
      }));
  }

  // --- Declarations ---

  private parseDeclaration(symbol: { name: string }): Declaration | null {
    const start = this.peek();
    const keyword = start.kind === "keyword" ? start.text : "";
    if (!DECLARATIONS.includes(keyword)) {
      this.fail(
        "a declaration (`roles`, `entity`, `event`, `policy`, `endpoint` or `listener`)",
        `Remove \`${start.text}\`, or start a declaration with one of the six keywords`,
      );
    }
    this.next();
    const named = (what: string, example: string, followers: string[] = []): Name => {
      const name = this.parseName(what, example, followers);
      if (name.text !== "") symbol.name = name.text;
      return name;
    };
    const { pos } = start;
    switch (keyword) {
      case "roles":
        return this.parseRoles(pos);
      case "entity":
        return this.parseEntity(
          pos,
          named("an entity name", "Invoice", ["tenant_scoped", "global"]),
        );
      case "event":
        return this.parseEvent(pos, named("an event name", "InvoicePaid"));
      case "policy":
        return this.parsePolicy(pos, named("a policy name", "is_member"));
      case "listener":
        return this.parseListener(pos, named("a listener name", "notify_on_paid", ["on"]));
      default: {
        // In `endpoint GET /plans` the name is missing; GET is not the name.
        const nameless = isMethod(this.peek().text) && this.peek(1).kind === "path";
        const followers = nameless ? [this.peek().text] : [];
        return this.parseEndpoint(start, named("an endpoint name", "list_invoices", followers));
      }
    }
  }

  private parseRoles(pos: Position): Declaration {
    const example = "roles { Owner Admin Member }";
    this.expect("{", example);
    const roles: Name[] = [];
    while (!this.at("}")) {
      if (this.at(",")) {
        this.report("another role name", "Separate roles with spaces, without commas");
        this.next();
      } else if (this.peek().kind === "eof" || this.atDeclaration()) {
        this.fail("`}` to close `roles`", "Add `}` after the last role");
      } else if (this.peek().kind === "ident" || this.peek().kind === "keyword") {
        roles.push(this.parseName("a role name", "Owner"));
      } else {
        this.report("a role name or `}`", `Write \`${example}\``);
        this.next();
      }
    }
    if (roles.length === 0) this.report("at least one role name", `Write \`${example}\``);
    this.next();
    return { kind: "roles", pos, roles };
  }

  private parseEntity(pos: Position, name: Name): Declaration {
    const example = `entity ${name.text || "Invoice"} tenant_scoped {`;
    let scope: EntityScope | null = null;
    while (!this.at("{")) {
      const token = this.peek();
      if (token.text === "tenant_scoped" || token.text === "global") {
        if (scope === null) scope = token.text;
        else this.report("`{` after the entity scope", `Keep one scope: \`${example}\``);
        this.next();
      } else {
        this.report("`tenant_scoped`, `global` or `{`", `Write \`${example}\``);
        // A misspelled scope is stepped over; anything else means the body is missing.
        if (token.kind !== "ident" || this.peek(1).text === ":") throw new Bail();
        this.next();
      }
    }
    this.next();

    const fields: EntityField[] = [];
    while (!this.at("}")) {
      if (this.peek().kind === "eof" || this.atDeclaration()) {
        this.report("`}` to close the entity", "Add `}` after the last field");
        return { kind: "entity", pos, name, scope, fields };
      }
      if (this.at(",")) {
        this.report("the next field", "Remove the `,`; entity fields are separated by newlines");
        this.next();
        continue;
      }
      const start = this.peek();
      try {
        const field = this.parseField();
        if (this.at("=")) {
          const value = this.peek(1).text;
          this.report("`@default(...)` for a default value", `Write \`@default(${value})\``);
          throw new Bail();
        }
        fields.push({ ...field, attributes: this.parseAttributes() });
      } catch (error) {
        if (!(error instanceof Bail)) throw error;
        if (this.peek() === start) this.next();
        this.skipUntil(() => this.at("}") || this.atField() || this.atDeclaration());
      }
    }
    this.next();
    return { kind: "entity", pos, name, scope, fields };
  }

  private parseEvent(pos: Position, name: Name): Declaration {
    const example = `event ${name.text || "InvoicePaid"} { invoice: Id<Invoice>, amount: Money }`;
    return { kind: "event", pos, name, fields: this.parseRecord(example) };
  }

  private parsePolicy(pos: Position, name: Name): Declaration {
    const example = `policy ${name.text || "is_member"} = user.role in [Owner, Admin]`;
    if (this.at("==") || this.at(":")) {
      this.report("`=` after the policy name", `Write \`${example}\``);
      this.next();
    } else {
      this.expect("=", example);
    }
    return { kind: "policy", pos, name, expr: this.parseOr() };
  }

  private parseListener(pos: Position, name: Name): Declaration {
    const example = `listener ${name.text || "notify_on_paid"} on InvoicePaid`;
    this.expect("on", example);
    const event = this.parseName("an event name", "InvoicePaid");
    let uses: Name[] | null = null;
    while (this.at("uses")) {
      if (uses !== null) {
        this.report("at most one `uses` clause", "Merge the lists: `uses db, email`");
      }
      this.next();
      uses = [...(uses ?? []), ...this.parseEffects()];
    }
    if (this.atClause()) {
      this.fail(
        "`uses` or the next declaration",
        `Remove the \`${this.peek().text}\` clause; a listener has only \`uses\``,
      );
    }
    return { kind: "listener", pos, name, event, uses: uses ?? [] };
  }

  // --- Endpoints ---

  private parseEndpoint(start: Token, name: Name): Declaration | null {
    let header: { method: HttpMethod; path: HttpPath } | null = null;
    try {
      header = { method: this.parseMethod(), path: this.parsePath() };
    } catch (error) {
      if (!(error instanceof Bail)) throw error;
      this.skipUntil(() => this.atClause() || this.atDeclaration());
    }
    const headerText = this.textSince(start);

    const parts: Omit<EndpointDecl, "kind" | "pos" | "name" | "method" | "path" | "output"> = {
      policy: null,
      public: null,
      input: null,
      errors: [],
      uses: [],
      emits: [],
    };
    let output: TypeNode | null = null;
    const clauses: Clause[] = [];

    while (this.peek().kind !== "eof" && !this.atDeclaration()) {
      const token = this.peek();
      const keyword = CLAUSES.find((clause) => this.at(clause));
      try {
        if (keyword === undefined) {
          this.fail(
            "an endpoint clause or the next declaration",
            `Remove \`${token.text}\`; the clauses are, in order: \`policy\` or \`public\`, \`input\`, \`output\`, \`errors\`, \`uses\`, \`emits\``,
          );
        }
        this.next();
        // A repeated clause is parsed for its own errors but does not replace the first one.
        const first = !clauses.some((clause) => clause.keyword === keyword);
        const clause: Clause = { keyword, token, text: keyword };
        clauses.push(clause);
        try {
          if (this.at(":")) {
            this.report(`no \`:\` after \`${keyword}\``, "Remove the `:`");
            this.next();
          }
          switch (keyword) {
            case "policy": {
              const policy = this.parseName("a policy name", "is_member", [...CLAUSES]);
              if (first) parts.policy = policy;
              break;
            }
            case "public":
              if (first) parts.public = token.pos;
              break;
            case "input": {
              const input = this.parseRecord("input { id: Id<Invoice> }");
              if (input.length === 0) {
                this.reportAt(
                  token,
                  "Expected at least one field in `input`",
                  "Remove the empty `input` clause",
                );
              }
              if (first) parts.input = input;
              break;
            }
            case "output": {
              const type = this.parseType();
              if (first) output = type;
              break;
            }
            case "errors": {
              const errors = this.parseList("an error name", "NotFound", "|");
              if (first) parts.errors = errors;
              break;
            }
            case "uses": {
              const uses = this.parseEffects();
              if (first) parts.uses = uses;
              break;
            }
            case "emits": {
              const emits = this.parseList("an event name", "InvoicePaid", ",");
              if (first) parts.emits = emits;
              break;
            }
          }
        } finally {
          clause.text = this.textSince(token);
        }
      } catch (error) {
        if (!(error instanceof Bail)) throw error;
        if (this.peek() === token) this.next();
        this.skipUntil(() => this.atClause() || this.atDeclaration());
      }
    }

    this.checkClauses(start, headerText, clauses);
    if (header === null || output === null) return null;
    return { kind: "endpoint", pos: start.pos, name, ...header, ...parts, output };
  }

  /** Each clause at most once, in the order of CLAUSES, and `output` is required. */
  private checkClauses(start: Token, headerText: string, clauses: Clause[]): void {
    // `policy` and `public` share the first slot. Having both is L025, reported by the checker.
    const slot = (keyword: ClauseKeyword): number => Math.max(1, CLAUSES.indexOf(keyword));
    const kept = clauses.filter(
      (clause, i) => clauses.findIndex((other) => other.keyword === clause.keyword) === i,
    );
    const texts = kept.map((clause) => ({ slot: slot(clause.keyword), text: clause.text }));
    if (!kept.some((clause) => clause.keyword === "output")) {
      texts.push({ slot: slot("output"), text: "output Json" });
    }
    const ordered = [
      headerText,
      ...texts.toSorted((a, b) => a.slot - b.slot).map(({ text }) => `  ${text}`),
    ].join("\n");

    for (const clause of clauses) {
      if (!kept.includes(clause)) {
        this.reportAt(
          clause.token,
          `Expected at most one \`${clause.keyword}\` clause, found another`,
          `Keep one \`${clause.keyword}\` clause:\n${ordered}`,
        );
      }
    }
    const misplaced = kept.find((clause, i) => {
      const previous = kept[i - 1];
      return previous !== undefined && slot(clause.keyword) < slot(previous.keyword);
    });
    if (misplaced !== undefined) {
      const before = kept.find((clause) => slot(clause.keyword) > slot(misplaced.keyword));
      this.reportAt(
        misplaced.token,
        `Expected \`${misplaced.keyword}\` before \`${before?.keyword}\``,
        `Reorder the clauses:\n${ordered}`,
      );
    }
    if (!kept.some((clause) => clause.keyword === "output")) {
      this.reportAt(
        start,
        "Expected an `output` clause in the endpoint",
        `Add \`output\` with the type the endpoint returns, for example:\n${ordered}`,
      );
    }
  }

  private parseMethod(): HttpMethod {
    const token = this.peek();
    const method = METHODS.find((candidate) => candidate === token.text.toUpperCase());
    if (method === undefined || token.kind !== "ident") {
      return this.fail(
        "an HTTP method (`GET`, `POST`, `PUT`, `PATCH` or `DELETE`)",
        "Write the method before the path: `endpoint list_invoices GET /invoices`",
      );
    }
    if (method !== token.text) this.report("an uppercase HTTP method", `Write \`${method}\``);
    this.next();
    return method;
  }

  private parsePath(): HttpPath {
    const token = this.peek();
    if (token.kind !== "path") {
      return this.fail(
        "a path starting with `/`",
        "Write the path after the method: `endpoint list_invoices GET /invoices`",
      );
    }
    this.next();
    const params: Name[] = [];
    let col = token.pos.col + 1;
    for (const segment of token.text.slice(1).split("/")) {
      if (segment.startsWith(":")) {
        params.push({ text: segment.slice(1), pos: { line: token.pos.line, col } });
      }
      col += [...segment].length + 1;
    }
    return { text: token.text, pos: token.pos, params };
  }

  // --- Fields, types and lists ---

  private parseField(): Field {
    const name = this.parseName("a field name", "amount");
    this.expect(":", `${name.text || "amount"}: Money`);
    return { name, type: this.parseType() };
  }

  /** `{ a: T, b: U }`, as used by events and `input`. */
  private parseRecord(example: string): Field[] {
    this.expect("{", example);
    const fields: Field[] = [];
    while (!this.at("}")) {
      const start = this.peek();
      if (start.kind === "eof" || this.atDeclaration() || (this.atClause() && !this.atField())) {
        this.fail("`}` to close the fields", `Write \`${example}\``);
      }
      try {
        fields.push(this.parseField());
        if (this.at("@")) {
          this.report(
            "`,` or `}`",
            "Remove the attribute; only entity fields can have `@unique`, `@index` or `@default`",
          );
          this.parseAttributes();
        }
        if (this.at(",")) {
          const comma = this.next();
          if (this.at("}")) {
            this.reportAt(comma, "Expected no `,` after the last field", "Remove the trailing `,`");
          }
        } else if (this.atField()) {
          this.report("`,` between fields", `Separate the fields with \`,\`: \`${example}\``);
        } else if (!this.at("}")) {
          this.fail("`,` or `}`", `Write \`${example}\``);
        }
      } catch (error) {
        if (!(error instanceof Bail)) throw error;
        if (this.peek() === start) this.next();
        this.skipUntil(
          () => this.at("}") || this.atField() || this.atClause() || this.atDeclaration(),
        );
      }
    }
    this.next();
    return fields;
  }

  private parseType(): TypeNode {
    const first = this.peek();
    if (first.kind !== "ident") {
      return this.fail("a type", "Write a type such as `String`, `Option<Text>` or `Draft | Sent`");
    }
    this.next();
    if (this.at("|")) {
      const tags: Name[] = [{ text: first.text, pos: first.pos }];
      while (this.at("|")) {
        this.next();
        if (this.peek().kind !== "ident" || this.atField()) {
          this.fail("a union tag after `|`", "Write the tags as `Draft | Sent | Paid`");
        }
        const tag = this.next();
        tags.push({ text: tag.text, pos: tag.pos });
      }
      return { kind: "union", pos: first.pos, tags };
    }
    let type: TypeNode = { kind: "ref", pos: first.pos, name: first.text, arg: null };
    if (this.at("<")) {
      this.next();
      type.arg = this.parseType();
      this.expect(">", `${first.text}<${type.arg.kind === "ref" ? type.arg.name : "Text"}>`);
    }
    while (this.at("[") && this.peek(1).text === "]") {
      this.report("`List<T>` for a list type", `Write \`List<${first.text}>\``);
      this.next();
      this.next();
      type = { kind: "ref", pos: first.pos, name: "List", arg: type };
    }
    return type;
  }

  private parseAttributes(): Attribute[] {
    const attributes: Attribute[] = [];
    while (this.at("@")) {
      const { pos } = this.next();
      const name = this.peek();
      if (name.text === "unique" || name.text === "index") {
        this.next();
        attributes.push({ kind: name.text, pos });
        if (this.at("(")) {
          const isCombination = name.text === "unique" && this.peek(1).kind === "ident";
          this.report(
            `no arguments after \`@${name.text}\``,
            isCombination
              ? "Write `@unique` if each value may exist once; it only covers one field. For a combination, add a `String` field that holds all the values, and make that one `@unique`"
              : `Write \`@${name.text}\``,
          );
          this.skipArguments();
        }
      } else if (name.text === "default") {
        this.next();
        this.expect("(", "@default(Draft)");
        const value = this.parseLiteral();
        this.expect(")", "@default(Draft)");
        attributes.push({ kind: "default", pos, value });
      } else {
        this.report(
          "`unique`, `index` or `default` after `@`",
          "Use `@unique`, `@index` or `@default(value)`, or remove the attribute",
        );
        if (name.kind !== "ident" || this.atField()) throw new Bail();
        this.next();
        if (this.at("(")) this.skipArguments();
      }
    }
    return attributes;
  }

  private skipArguments(): void {
    this.skipUntil(() => this.at(")") || this.at("}") || this.atField() || this.atDeclaration());
    if (this.at(")")) this.next();
  }

  private parseLiteral(): Literal {
    const token = this.peek();
    const { kind, pos, text } = token;
    switch (kind) {
      case "integer":
      case "decimal":
        this.next();
        return { kind, pos, text };
      case "string":
        this.next();
        return { kind, pos, value: text };
      case "ident":
        this.next();
        return { kind: "tag", pos, name: text };
      case "keyword":
        if (text === "true" || text === "false") {
          this.next();
          return { kind: "boolean", pos, value: text === "true" };
        }
    }
    return this.fail(
      "a default value",
      'Write a literal such as `@default(0)`, `@default("EUR")`, `@default(true)` or `@default(Draft)`',
    );
  }

  private parseEffects(): Name[] {
    return this.parseList("a side effect", "db", ",");
  }

  /** One or more names separated by `,` or `|`, with no trailing separator. */
  private parseList(what: string, example: string, separator: "," | "|"): Name[] {
    const wrong = separator === "," ? "|" : ",";
    const names: Name[] = [];
    for (;;) {
      if (this.peek().kind !== "ident" && (this.peek().kind !== "keyword" || this.atListEnd())) {
        const fix = this.at("[")
          ? `Write the list without brackets: \`${example}\``
          : `Write ${what} such as \`${example}\``;
        this.fail(what, fix);
      }
      names.push(this.parseName(what, example));
      if (this.at(wrong) || this.peek().kind === "ident") {
        this.report(`\`${separator}\` between names`, `Separate the names with \`${separator}\``);
        if (this.at(wrong)) this.next();
      } else if (this.at(separator)) {
        const token = this.next();
        if (this.atListEnd()) {
          this.reportAt(
            token,
            `Expected no \`${separator}\` after the last name`,
            `Remove the trailing \`${separator}\``,
          );
          return names;
        }
      } else {
        return names;
      }
    }
  }

  private atListEnd(): boolean {
    return this.peek().kind === "eof" || this.at("]") || this.atClause() || this.atDeclaration();
  }

  // --- Policy expressions ---

  private parseOr(): PolicyExpr {
    return this.parseOperands("or", () => this.parseOperands("and", () => this.parseNot()));
  }

  private parseOperands(kind: "or" | "and", parseOperand: () => PolicyExpr): PolicyExpr {
    const first = parseOperand();
    const operands = [first];
    while (this.at(kind)) {
      this.next();
      operands.push(parseOperand());
    }
    return operands.length === 1 ? first : { kind, pos: first.pos, operands };
  }

  private parseNot(): PolicyExpr {
    if (!this.at("not")) return this.parsePrimary();
    const { pos } = this.next();
    return { kind: "not", pos, operand: this.parseNot() };
  }

  private parsePrimary(): PolicyExpr {
    const { pos } = this.peek();
    if (this.at("(")) {
      this.next();
      const expr = this.parseOr();
      this.expect(")", "(user.role == Owner or user.role == Admin)");
      return expr;
    }
    const example = "user.role in [Owner, Admin]";
    this.expect("user", example);
    this.expect(".", example);
    if (this.peek().text !== "role") {
      this.fail(
        "`role` after `user.`",
        `Write \`${example}\`; policies can only test \`user.role\``,
      );
    }
    this.next();
    if (this.at("in")) {
      this.next();
      this.expect("[", example);
      const roles = this.parseList("a role name", "Owner", ",");
      this.expect("]", example);
      return { kind: "role_in", pos, roles };
    }
    if (this.at("=")) {
      this.report("`in` or `==` after `user.role`", "Write `user.role == Owner`");
      this.next();
    } else if (!this.at("==")) {
      this.fail("`in` or `==` after `user.role`", `Write \`${example}\` or \`user.role == Owner\``);
    } else {
      this.next();
    }
    return { kind: "role_eq", pos, role: this.parseName("a role name", "Owner") };
  }

  // --- Names ---

  /**
   * Parses a name. A missing or invalid one is reported and gives an empty or invalid `text`, and
   * parsing goes on. `followers` are words that mean the name was left out.
   */
  private parseName(what: string, example: string, followers: string[] = []): Name {
    const token = this.peek();
    if (token.kind === "ident" && !followers.includes(token.text)) {
      this.next();
      return { text: token.text, pos: token.pos };
    }
    const missing = { text: "", pos: token.pos };
    if (token.kind !== "keyword" || followers.includes(token.text)) {
      this.report(what, `Add ${what}, for example \`${example}\``);
      if (token.kind === "integer" || token.kind === "decimal" || token.kind === "string") {
        this.next();
      }
      return missing;
    }
    // A keyword that starts a new line begins the next declaration; it was not meant as a name.
    const previous = this.tokens[this.index - 1];
    if (this.atDeclaration() && previous !== undefined && previous.pos.line < token.pos.line) {
      this.report(what, `Add ${what}, for example \`${example}\``);
      return missing;
    }
    const renamed = /^[A-Z]/.test(example)
      ? `${token.text.replace(/(^|_)([a-z])/g, (_, __, letter: string) => letter.toUpperCase())}Value`
      : `${token.text}${this.isReferenceNext() ? "_id" : "_value"}`;
    this.report(`${what}, not a reserved word`, `Rename it, for example to \`${renamed}\``);
    this.next();
    return { text: token.text, pos: token.pos };
  }

  /** Whether the current token is the name of a field of type `Id<E>` or `Option<Id<E>>`. */
  private isReferenceNext(): boolean {
    if (this.peek(1).text !== ":") return false;
    const isOptional = this.peek(2).text === "Option" && this.peek(3).text === "<";
    return this.peek(isOptional ? 4 : 2).text === "Id";
  }

  // --- Token helpers ---

  private peek(ahead = 0): Token {
    const token = this.tokens[Math.min(this.index + ahead, this.tokens.length - 1)];
    if (token === undefined) throw new Error("the lexer always ends with an eof token");
    return token;
  }

  private next(): Token {
    const token = this.peek();
    if (token.kind !== "eof") this.index += 1;
    return token;
  }

  /** Whether the next token is this keyword or punctuation. */
  private at(text: string): boolean {
    const token = this.peek();
    return (token.kind === "keyword" || token.kind === "punct") && token.text === text;
  }

  private atField(): boolean {
    const { kind } = this.peek();
    const colon = this.peek(1);
    return (kind === "ident" || kind === "keyword") && colon.kind === "punct" && colon.text === ":";
  }

  private atClause(): boolean {
    return CLAUSES.some((clause) => this.at(clause)) && !this.atDeclaration();
  }

  /**
   * Whether a declaration starts here. `event: String` is a badly named field, and `policy x` is an
   * endpoint clause unless what follows can only belong to a policy declaration.
   */
  private atDeclaration(): boolean {
    const token = this.peek();
    if (token.kind !== "keyword" || !DECLARATIONS.includes(token.text)) return false;
    if (this.atField()) return false;
    if (token.text !== "policy") return true;
    const after = this.peek(2);
    return (
      this.peek(1).text === "=" ||
      (after.kind !== "ident" && ["=", "==", ":", "user", "not", "("].includes(after.text))
    );
  }

  private expect(text: string, example: string): void {
    if (!this.at(text)) this.fail(`\`${text}\``, `Write \`${example}\``);
    this.next();
  }

  private skipUntil(stop: () => boolean): void {
    while (this.peek().kind !== "eof" && !stop()) this.next();
  }

  /** Source from `start` up to the last token consumed. */
  private textSince(start: Token): string {
    const last = this.tokens[this.index - 1] ?? start;
    return this.source.slice(start.start, Math.max(last.end, start.end));
  }

  // --- Reporting ---

  /** Reports the next token as unexpected, once per token: later reports there are follow-ups. */
  private report(expected: string, fix: string): void {
    const token = this.peek();
    if (this.unexpectedAt.has(token.start)) return;
    this.unexpectedAt.add(token.start);
    this.reportAt(token, `Expected ${expected}, found ${describe(token)}`, fix);
  }

  private reportAt(token: Token, message: string, fix: string): void {
    // The declaration being parsed, even when the token already belongs to the next one.
    const symbol = this.symbols.at(-1);
    this.problems.push({ pos: token.pos, offset: token.start, symbol, message, fix });
  }

  private fail(expected: string, fix: string): never {
    this.report(expected, fix);
    throw new Bail();
  }
}

function isMethod(text: string): boolean {
  return METHODS.some((method) => method === text);
}

function describe(token: Token): string {
  if (token.kind === "eof") return "the end of the file";
  if (token.kind === "string") return `the string ${JSON.stringify(token.text)}`;
  return KEYWORDS.has(token.text) ? `the keyword \`${token.text}\`` : `\`${token.text}\``;
}
