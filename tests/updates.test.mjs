import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { UPDATES, unseenUpdates } from "../updates.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const v = (version) => ({ version, date: "2026-12-27", changes: ["x"] });
const LIST = [v("1.3"), v("1.2"), v("1.1")];
const versions = (list) => list.map((u) => u.version);

test("he sees every update since the one he last saw, newest first", () => {
  assert.deepEqual(versions(unseenUpdates(LIST, "1.3", "1.2")), ["1.3"]);
  assert.deepEqual(versions(unseenUpdates(LIST, "1.3", "1.1")), ["1.3", "1.2"]);
});

test("nothing new means no popup", () => {
  assert.deepEqual(unseenUpdates(LIST, "1.3", "1.3"), []);
});

test("a phone from before the popup existed gets everything in the list", () => {
  assert.deepEqual(versions(unseenUpdates(LIST, "1.3", null)), ["1.3", "1.2", "1.1"]);
});

test("a half-loaded update waits: never announces something that isn't running yet", () => {
  assert.deepEqual(versions(unseenUpdates(LIST, "1.2", "1.1")), ["1.2"], "app older than the list");
  assert.deepEqual(unseenUpdates(LIST, "1.4", "1.3"), [], "list older than the app");
  assert.deepEqual(unseenUpdates(LIST, "1.2", "1.3"), [], "he already saw a newer one");
});

test("every update has its own version, a date and at least one change", () => {
  assert.equal(new Set(versions(UPDATES)).size, UPDATES.length);
  for (const u of UPDATES) {
    assert.match(u.version, /^\d+\.\d+$/);
    assert.match(u.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(u.changes.length && u.changes.every((c) => c.trim()));
  }
  assert.deepEqual([...UPDATES].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)), UPDATES, "newest first");
});

test("the app runs the version at the top of the list", () => {
  const running = readFileSync(`${root}app.js`, "utf8").match(/^const VERSION = "(.+?)";/m)?.[1];
  assert.equal(running, UPDATES[0].version);
});

test("the app wasn't changed without telling him: add an entry to updates.js", (t) => {
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  let last;
  try { last = git("log", "-1", "--format=%H", "--", "updates.js"); } catch { return t.skip("no git here"); }
  if (!last || git("status", "--porcelain", "--", "updates.js")) return; // the entry is being written now
  assert.equal(git("diff", "--name-only", last, "--", "app.js", "logic.js", "styles.css", "index.html"), "");
});
