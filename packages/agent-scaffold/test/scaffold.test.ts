import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { scaffold } from "../src/index.js";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((p) => rm(p, { recursive: true, force: true })));
});
test.each(["agent", "skill"] as const)(
  "%s has one canonical body and six references",
  async (kind) => {
    const root = await mkdtemp(join(tmpdir(), "scaffold-test-"));
    roots.push(root);
    const result = await scaffold(root, kind, "example", "Portable example");
    expect(result.files).toHaveLength(7);
    const local = result.canonical.replace(".agent-config/", ".local/");
    for (const file of result.files.filter((p) => p !== result.canonical)) {
      const reference = await readFile(join(root, file), "utf8");
      expect(reference).toContain(`If \`${local}\` exists, read and follow that file.`);
      expect(reference).toContain(`Otherwise read and follow \`${result.canonical}\`.`);
    }
    await expect(scaffold(root, kind, "example", "Another body")).rejects.toThrow("Refusing");
    expect(await readFile(join(root, result.canonical), "utf8")).toContain("Portable example");
  },
);
test("rejects traversal before writing", async () => {
  await expect(scaffold(tmpdir(), "agent", "../bad", "bad")).rejects.toThrow();
});

test("shared-first skills require the canonical body in every discovery reference", async () => {
  const root = await mkdtemp(join(tmpdir(), "scaffold-test-"));
  roots.push(root);
  const result = await scaffold(root, "skill", "example", "Portable example", {
    sharedFirst: true,
  });
  const pointer = [
    "---",
    "name: example",
    'description: "Portable example"',
    "---",
    "<!-- agent-config-managed: skill-reference -->",
    "Read and follow `.agent-config/skills/example/SKILL.md` first. If it is missing, stop and report the assignment blocked.",
    "Apply `.local/skills/example/SKILL.md` only as the shared skill permits.",
    "",
  ].join("\n");
  expect(result.files).toHaveLength(7);
  for (const prefix of ["", "static-references/"]) {
    for (const harness of [".claude", ".github", ".agents"]) {
      const reference = join(root, prefix, harness, "skills/example/SKILL.md");
      expect(await readFile(reference, "utf8")).toBe(pointer);
    }
  }
});

test("rejects shared-first agent scaffolds before writing any files", async () => {
  const root = await mkdtemp(join(tmpdir(), "scaffold-test-"));
  roots.push(root);
  await expect(
    scaffold(root, "agent", "example", "Portable example", { sharedFirst: true }),
  ).rejects.toThrow("skill");
  expect(await readdir(root)).toEqual([]);
});
