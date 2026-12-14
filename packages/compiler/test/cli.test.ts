import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { errorCodes, explain } from "../src/explain.ts";
import { COMPILER_VERSION } from "../src/index.ts";

const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const fullExample = readFileSync(
  new URL("./fixtures/full-example.ananke", import.meta.url),
  "utf8",
);
const reference = readFileSync(new URL("../../../docs/errors.md", import.meta.url), "utf8");
let root = "";

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "anankec-"));
});
afterEach(() => {
  rmSync(root, { recursive: true });
});

function write(path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

function anankec(...args: string[]) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [cli, ...args], {
    cwd: root,
    encoding: "utf8",
  });
  return { status, stdout, stderr };
}

/** A copy of the example application, with real handlers and tests. */
const copyExample = () =>
  cpSync(new URL("./apps/invoicing/", import.meta.url), root, { recursive: true });
const read = (path: string) => readFileSync(join(root, path), "utf8");
/** The code, file and message of every error. */
const check = () => {
  const diagnostics: { code: string; file: string; message: string; fix: string }[] = JSON.parse(
    anankec("check", "--json").stdout,
  );
  return diagnostics;
};

/** The full example, with contracts and the billing module in their own files. */
function writeExample(): void {
  const start = fullExample.indexOf("policy can_manage_invoices");
  write("ananke/contracts/example.ananke", fullExample.slice(0, start));
  write("ananke/billing/example.ananke", fullExample.slice(start));
  write(
    "ananke.modules.yaml",
    `modules:
  billing:
    owns: [Customer, Invoice, Plan]
    publishes: [InvoicePaid]
    subscribes: [InvoicePaid]
`,
  );
}

describe("anankec check", () => {
  test("passes on the example application", () => {
    copyExample();
    expect(anankec("check")).toEqual({ status: 0, stdout: "No errors in 3 files.\n", stderr: "" });
    expect(anankec("check", "--json")).toEqual({ status: 0, stdout: "[]\n", stderr: "" });
  });

  test("reads nested directories and only .ananke files, and prints each error with its fix", () => {
    write("ananke/contracts/base.ananke", "roles { Owner }\nevent Paid {}\n");
    write("ananke/billing/notify.ananke", "listener notify on Piad\n");
    write("ananke/notes.txt", "not ananke");
    expect(anankec("check")).toEqual({
      status: 1,
      stdout: `ananke/billing/notify.ananke:1:20 error L030 (in notify)
  The event \`Piad\` is not declared
  Fix: Replace \`Piad\` with \`Paid\`

1 error in 1 file. Run \`anankec explain L030\` for an example of a fix.
`,
      stderr: "",
    });
  });

  test("--json prints the diagnostics, also for a project given by path", () => {
    write("app/ananke/a.ananke", "entity A global {}\n");
    const { status, stdout } = anankec("check", "app", "--json");
    expect(status).toBe(1);
    expect(JSON.parse(stdout)).toMatchObject([
      { code: "L013", severity: "error", file: "ananke/a.ananke", symbol: "" },
    ]);
  });

  test("exits with 2 when there is nothing to check", () => {
    expect(anankec("check")).toMatchObject({ status: 2, stdout: "" });
    mkdirSync(join(root, "ananke"));
    const { status, stderr } = anankec("check");
    expect(status).toBe(2);
    expect(stderr).toContain("no .ananke files");
  });

  test("L041 for a handler that imports drizzle-orm or calls fetch", () => {
    copyExample();
    const file = "src/handlers/billing/list_plans.ts";
    const handler = readFileSync(join(root, file), "utf8");
    write(
      file,
      `import { sql } from "drizzle-orm";\n${handler}void fetch("https://example.com");\n`,
    );
    const { status, stdout } = anankec("check", "--json");
    expect(status).toBe(1);
    const where = { code: "L041", severity: "error", file, symbol: "list_plans" };
    expect(JSON.parse(stdout)).toMatchObject([
      { ...where, line: 1, col: 21, fix: expect.stringContaining("ctx.db") },
      { ...where, line: 9, col: 6, fix: expect.stringContaining("ctx.http.fetch") },
    ]);
  });

  test("L040 until the business test is written, at the declaration", () => {
    copyExample();
    const file = "src/handlers/billing/mark_paid.test.ts";
    rmSync(join(root, file));
    const expected = { code: "L040", file: "ananke/billing/invoices.ananke", line: 16, col: 10 };
    expect(JSON.parse(anankec("check", "--json").stdout)).toMatchObject([
      { ...expected, symbol: "mark_paid", fix: expect.stringContaining("anankec build") },
    ]);
    expect(anankec("build").stdout).toContain(`Created ${file}\n`);
    expect(JSON.parse(anankec("check", "--json").stdout)).toMatchObject([
      { ...expected, symbol: "mark_paid", fix: expect.stringContaining(file) },
    ]);
  });

  test.each(["invoicing", "helpdesk"])("takes under a second on examples/%s", (name) => {
    const example = fileURLToPath(new URL(`../../../examples/${name}`, import.meta.url));
    const { stdout, milliseconds } = timeCheck(example);
    expect(stdout).toMatch(/^No errors in \d+ files\.\n$/);
    expect(milliseconds).toBeLessThan(1000);
  });

  // A second is close to what this takes on a slow CI machine.
  test("takes under two seconds on a project with 200 modules", () => {
    writeExample();
    const names = Array.from({ length: 200 }, (_, i) => i);
    const entities = names.map(
      (i) =>
        `entity E${i} tenant_scoped { a: Id<Customer> b: Draft | Sent @default(Sent) ${i === 0 ? "" : `c: Id<E${i - 1}>`} }\n`,
    );
    write("ananke/contracts/more.ananke", entities.join(""));
    const modules = names.map((i) => `  m${i}:\n    owns: [E${i}]\n    consumes: [Customer]\n`);
    write("ananke.modules.yaml", read("ananke.modules.yaml") + modules.join(""));
    for (const i of names) {
      write(
        `ananke/m${i}/all.ananke`,
        `endpoint get_${i} GET /e${i}/:id policy is_member input { id: Id<E${i}> } output E${i} uses db\n`,
      );
    }
    anankec("contract", "accept");
    anankec("build");
    const { stdout, milliseconds } = timeCheck(root);
    // Every business test is still missing.
    expect(stdout).toContain("\n204 errors in 201 files.");
    expect(milliseconds).toBeLessThan(2000);
  });
});

describe("anankec build", () => {
  const generated = (file: string) => readFileSync(join(root, "generated", file), "utf8");

  test("writes the generated files, and the same ones on a second run", () => {
    writeExample();
    expect(anankec("build")).toEqual({
      status: 0,
      stdout: [
        "Wrote 16 files to generated/.",
        ...["send_invoice", "list_plans", "mark_paid", "notify_on_paid"].flatMap((name) => [
          `Created src/handlers/billing/${name}.ts`,
          `Created src/handlers/billing/${name}.test.ts`,
        ]),
        "",
      ].join("\n"),
      stderr: "",
    });
    expect(generated("types.ts")).toContain("// from contracts/example.ananke:3\n");
    const first = generated("schema.ts");
    expect(anankec("build").stdout).toBe("Wrote 16 files to generated/.\n");
    expect(generated("schema.ts")).toBe(first);
  });

  test("never overwrites a handler or a business test", () => {
    writeExample();
    const files = ["send_invoice.ts", "send_invoice.test.ts"].map(
      (f) => `src/handlers/billing/${f}`,
    );
    for (const file of files) write(file, "mine");
    anankec("build");
    for (const file of files) expect(readFileSync(join(root, file), "utf8")).toBe("mine");
    expect(existsSync(join(root, "src/handlers/billing/mark_paid.ts"))).toBe(true);
  });

  test("removes the files of the last build that are no longer generated, and nothing else", () => {
    writeExample();
    anankec("build");
    write("generated/tests/notes.txt", "not ours");
    const file = "ananke/billing/example.ananke";
    write(file, read(file).replace("endpoint mark_paid", "endpoint pay"));
    anankec("build");
    expect(existsSync(join(root, "generated/tests/mark_paid.security.test.ts"))).toBe(false);
    expect(generated("tests/pay.security.test.ts")).toContain("pay");
    expect(generated("tests/notes.txt")).toBe("not ours");
    // Business code is never removed.
    expect(existsSync(join(root, "src/handlers/billing/mark_paid.ts"))).toBe(true);
  });

  describe("files of the last build that are no longer generated", () => {
    const TEST = "generated/tests/mark_paid.security.test.ts";
    const exists = (path: string) => existsSync(join(root, path));
    /** Builds, and then renames the endpoint that TEST belongs to. */
    const makeStale = () => {
      copyExample();
      anankec("build");
      const file = "ananke/billing/invoices.ananke";
      write(file, read(file).replace("endpoint mark_paid", "endpoint pay"));
      expect(exists(TEST)).toBe(true);
    };
    const addToManifest = (path: string, text: string) => {
      const manifest = JSON.parse(read("generated/manifest.json"));
      const hash = createHash("sha256").update(text).digest("hex");
      manifest.files[path] = `sha256-${hash}`;
      write("generated/manifest.json", JSON.stringify(manifest));
    };

    test("an edited one is kept and reported, by the build and by every check after it", () => {
      makeStale();
      const edited = `${read(TEST)}// mine\n`;
      write(TEST, edited);
      const { status, stdout } = anankec("build");
      expect(status).toBe(1);
      expect(stdout).toContain(`${TEST}:1:1 error L051`);
      expect(stdout).toContain("Fix: Move");
      expect(read(TEST)).toBe(edited);
      // The rest of the build is complete.
      expect(exists("generated/tests/pay.security.test.ts")).toBe(true);
      const problem = { code: "L051", file: TEST };
      expect(check()).toContainEqual(expect.objectContaining(problem));
      anankec("build");
      expect(read(TEST)).toBe(edited);
      rmSync(join(root, TEST));
      expect(check()).not.toContainEqual(expect.objectContaining(problem));
    });

    test("Windows line endings are not an edit", () => {
      makeStale();
      write(TEST, read(TEST).replaceAll("\n", "\r\n"));
      expect(anankec("build").status).toBe(0);
      expect(exists(TEST)).toBe(false);
    });

    test("the notes of a removed module are removed, unless they were edited", () => {
      copyExample();
      const modules = read("ananke.modules.yaml");
      const notes = "ananke/extra/MODULE.md";
      for (const isEdited of [false, true]) {
        write("ananke.modules.yaml", `${modules.trimEnd()}\n  extra:\n`);
        anankec("build");
        expect(exists(notes)).toBe(true);
        if (isEdited) write(notes, "mine");
        write("ananke.modules.yaml", modules);
        expect(anankec("build").status).toBe(isEdited ? 1 : 0);
        expect(exists(notes)).toBe(isEdited);
      }
      expect(check()).toMatchObject([{ code: "L051", file: notes }]);
    });

    test("paths that anankec does not write are never touched, whatever the manifest says", () => {
      copyExample();
      anankec("build");
      const outside = join(root, "..", `${basename(root)}-outside.txt`);
      const paths = [
        `../${basename(outside)}`,
        `generated/../../${basename(outside)}`,
        outside,
        "src/lib/mine.ts",
        "generated/../src/lib/mine.ts",
        "ananke/billing/../../src/lib/mine.ts",
        "ananke.lock",
        "ananke/billing/invoices.ananke",
        "generated\\..\\src\\lib\\mine.ts",
        "generated/tests",
        "generated/",
        "",
      ];
      const lock = read("ananke.lock");
      const invoices = read("ananke/billing/invoices.ananke");
      try {
        writeFileSync(outside, "mine");
        write("src/lib/mine.ts", "mine");
        for (const path of paths) {
          addToManifest(path, "mine");
          if (path === "ananke.lock") addToManifest(path, lock);
          if (path.endsWith("invoices.ananke")) addToManifest(path, invoices);
        }
        expect(check()).toMatchObject([{ code: "L051", fix: "Run `anankec build`" }]);
        expect(anankec("build")).toMatchObject({ status: 0, stderr: "" });
        expect(readFileSync(outside, "utf8")).toBe("mine");
        expect(read("src/lib/mine.ts")).toBe("mine");
        expect(read("ananke.lock")).toBe(lock);
        expect(read("ananke/billing/invoices.ananke")).toBe(invoices);
        expect(check()).toEqual([]);
      } finally {
        rmSync(outside, { force: true });
      }
    });

    test("nothing is removed through a symbolic link", () => {
      copyExample();
      anankec("build");
      write("elsewhere/a.ts", "mine");
      symlinkSync(join(root, "elsewhere"), join(root, "generated/linked"), "dir");
      symlinkSync(join(root, "elsewhere/a.ts"), join(root, "generated/a.ts"));
      addToManifest("generated/linked/a.ts", "mine");
      addToManifest("generated/a.ts", "mine");
      expect(anankec("build").status).toBe(1);
      expect(read("elsewhere/a.ts")).toBe("mine");
      expect(read("generated/a.ts")).toBe("mine");
    });
  });

  test("leaves the previous output alone when there are errors", () => {
    write("ananke/a.ananke", "roles { Owner }\nentity A { x: Int }\n");
    write("generated/types.ts", "previous");
    const { status, stdout } = anankec("build");
    expect(status).toBe(1);
    expect(stdout).toContain("error L010");
    expect(generated("types.ts")).toBe("previous");
    expect(() => generated("schema.ts")).toThrow();
  });
});

describe("anankec explain", () => {
  test("prints the cause and both examples", () => {
    const { status, stdout } = anankec("explain", "l002");
    expect(status).toBe(0);
    expect(stdout).toMatch(/^L002: Unknown type/);
    expect(stdout).toContain("Fails:");
    expect(stdout).toContain("Fixed:");
    expect(stdout).not.toContain("L003");
  });

  test("knows every code in the reference", () => {
    const codes = errorCodes(reference);
    expect(codes).toHaveLength(28);
    // Not through the command: starting it once per code takes too long on a slow machine.
    for (const code of codes) expect(explain(code, reference)).toContain(`${code}: `);
  });
});

describe("the contract lock", () => {
  const CONTRACTS = "ananke/contracts/contracts.ananke";

  test("L050 for a changed, new or removed contract, until it is accepted", () => {
    copyExample();
    const original = read(CONTRACTS);
    write(CONTRACTS, `${original}// A comment is a change too.\n`);
    write("ananke/contracts/more.ananke", "event Extra {}\n");
    anankec("build");
    expect(check()).toMatchObject([
      { code: "L050", file: CONTRACTS, message: expect.stringContaining("has changed") },
      {
        code: "L050",
        file: "ananke/contracts/more.ananke",
        message: expect.stringContaining("is new"),
      },
    ]);

    const { status, stdout } = anankec("contract", "accept");
    expect(status).toBe(0);
    expect(stdout).toContain(`Accepted: ${CONTRACTS} has changed\n`);
    expect(check()).toEqual([]);
    expect(anankec("contract", "accept").stdout).toBe("ananke.lock is up to date.\n");

    rmSync(join(root, "ananke/contracts/more.ananke"));
    anankec("build");
    expect(check()).toMatchObject([
      { code: "L050", message: expect.stringContaining("has been removed") },
    ]);
  });

  test("building does not accept a contract", () => {
    copyExample();
    const before = read("ananke.lock");
    write(CONTRACTS, `${read(CONTRACTS)}event Extra {}\n`);
    expect(anankec("build").status).toBe(0);
    expect(read("ananke.lock")).toBe(before);
    expect(check().map(({ code }) => code)).toEqual(["L050"]);
  });

  test("L050 without a lock file and after a bad merge of it", () => {
    copyExample();
    const lock = read("ananke.lock");
    rmSync(join(root, "ananke.lock"));
    expect(check()).toMatchObject([{ code: "L050", file: CONTRACTS }]);
    for (const broken of [`<<<<<<< HEAD\n${lock}`, "{}", "null", '{ "files": { "a": 1 } }']) {
      write("ananke.lock", broken);
      expect(check()).toMatchObject([{ code: "L050", file: "ananke.lock" }]);
    }
    anankec("contract", "accept");
    expect(read("ananke.lock")).toBe(lock);
  });

  test("other declarations are not locked, and line endings do not matter", () => {
    copyExample();
    write(CONTRACTS, read(CONTRACTS).replaceAll("\n", "\r\n"));
    const file = "ananke/billing/invoices.ananke";
    write(file, `${read(file)}\n// more\n`);
    expect(check()).toEqual([]);
  });

  test("accepts nothing while a declaration has errors", () => {
    copyExample();
    const before = read("ananke.lock");
    write(CONTRACTS, `${read(CONTRACTS)}entity X global { a: Nope }\n`);
    const { status, stdout } = anankec("contract", "accept");
    expect(status).toBe(1);
    expect(stdout).toContain("error L002");
    expect(read("ananke.lock")).toBe(before);
  });
});

describe("the manifest", () => {
  const SECURITY_TEST = "generated/tests/mark_paid.security.test.ts";

  test.each(["generated/routes.ts", "generated/openapi.json", SECURITY_TEST])(
    "L051 for %s edited by hand, until the next build",
    (file) => {
      copyExample();
      const original = read(file);
      write(file, `${original}\n`);
      expect(check()).toMatchObject([
        { code: "L051", file, message: `${file} was edited by hand` },
      ]);
      anankec("build");
      expect(read(file)).toBe(original);
      expect(check()).toEqual([]);
    },
  );

  test("L051 for an edited file whose hash in the manifest was edited as well", () => {
    copyExample();
    const before = read("generated/manifest.json");
    write(SECURITY_TEST, "export {};\n");
    const hash = createHash("sha256").update("export {};\n").digest("hex");
    const entry = new RegExp(`("${SECURITY_TEST}": "sha256-)\\w+`);
    write("generated/manifest.json", before.replace(entry, `$1${hash}`));
    expect(read("generated/manifest.json")).not.toBe(before);
    expect(check()).toMatchObject([{ code: "L051", fix: "Run `anankec build`" }]);
  });

  test("L051 for a deleted file and for a file that anankec did not write", () => {
    copyExample();
    rmSync(join(root, SECURITY_TEST));
    expect(check()).toMatchObject([{ code: "L051", fix: "Run `anankec build`" }]);
    anankec("build");
    write("generated/helpers.ts", "export {};\n");
    expect(check()).toMatchObject([{ code: "L051", file: "generated/helpers.ts" }]);
  });

  test("L051 once when the last build is out of date, or was never run", () => {
    copyExample();
    const file = "ananke/billing/invoices.ananke";
    write(file, `// A new first line moves every declaration.\n${read(file)}`);
    const outdated = {
      code: "L051",
      file: "generated/manifest.json",
      message: "generated/ does not match the declarations",
    };
    expect(check()).toMatchObject([outdated]);
    rmSync(join(root, "generated"), { recursive: true });
    expect(check()).toMatchObject([outdated]);
  });

  test("Windows line endings and hidden files are not errors", () => {
    copyExample();
    write("generated/routes.ts", read("generated/routes.ts").replaceAll("\n", "\r\n"));
    write("generated/.DS_Store", "");
    expect(check()).toEqual([]);
  });
});

describe("usage", () => {
  test.each([
    [[], "expected a command"],
    [["chekc"], "unknown command `chekc`"],
    [["check", "--jsno"], "--jsno"],
    [["check", "a", "b"], "unexpected argument `b`"],
    [["build", "--json"], "use `anankec check --json`"],
    [["init", "--json"], "has no --json output"],
    [["contract"], "use `anankec contract accept`"],
    [["contract", "reject"], "use `anankec contract accept`"],
    [["explain"], "expected an error code"],
    [["explain", "L999"], "unknown error code `L999`"],
  ])("anankec %j exits with 2", (args, message) => {
    const { status, stdout, stderr } = anankec(...args);
    expect([status, stdout]).toEqual([2, ""]);
    expect(stderr).toContain(message);
  });

  test("--version and --help succeed", () => {
    expect(anankec("--version")).toMatchObject({
      status: 0,
      stdout: `anankec ${COMPILER_VERSION}\n`,
    });
    expect(anankec("--help").stdout).toContain("anankec check [path] [--json]");
  });
});

/**
 * Runs `anankec check` five times and gives the fastest, because a shared machine such as CI is
 * slower at some moments. It is the time on the processor, so that the tests that run at the same
 * time do not count.
 */
function timeCheck(cwd: string): { stdout: string; milliseconds: number } {
  const report = `process.on("exit", () => {
    const { user, system } = process.cpuUsage();
    process.stderr.write(String((user + system) / 1000));
  });`;
  const runs = Array.from({ length: 5 }, () => {
    const { stdout, stderr } = spawnSync(
      process.execPath,
      ["--import", `data:text/javascript,${encodeURIComponent(report)}`, cli, "check"],
      { cwd, encoding: "utf8" },
    );
    expect(Number(stderr)).toBeGreaterThan(0);
    return { stdout, milliseconds: Number(stderr) };
  });
  return runs.reduce((best, run) => (run.milliseconds < best.milliseconds ? run : best));
}
