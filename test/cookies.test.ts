import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readYoutubeCookie } from "../src/cookies.js";

// Vitest cannot import node:sqlite.
const { DatabaseSync } = process.getBuiltinModule("node:sqlite");

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "yfm-test-")); });
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true });
});

function cookies(name: string, value: string): string {
  const path = join(dir, name);
  const db = new DatabaseSync(path);
  db.exec("CREATE TABLE moz_cookies (name TEXT, value TEXT, host TEXT, originAttributes TEXT)");
  const add = db.prepare("INSERT INTO moz_cookies VALUES (?, ?, ?, ?)");
  add.run("SID", value, ".youtube.com", "");
  add.run("SID", "embedded", ".youtube.com", "^partitionKey=x");
  add.run("theme", "dark", ".youtube.com", "");
  add.run("SID", "other", ".example.com", "");
  db.close();
  return path;
}

describe("cookies", () => {
  it("sends only the sign-in cookies", () => {
    expect(readYoutubeCookie({ cookiesDb: cookies("a.sqlite", "one") })).toBe("SID=one");
  });
  it("prefers an account's own file over the environment", () => {
    vi.stubEnv("YOUTUBE_FEED_MCP_COOKIE", "SID=env");
    expect(readYoutubeCookie({ cookiesDb: cookies("a.sqlite", "one") })).toBe("SID=one");
    expect(readYoutubeCookie({})).toBe("SID=env");
  });
  it("keeps accounts apart when they are read at once", async () => {
    const files = ["one", "two", "three"].map((v) => cookies(`${v}.sqlite`, v));
    const read = await Promise.all(files.map(async (cookiesDb) => readYoutubeCookie({ cookiesDb })));
    expect(read).toEqual(["SID=one", "SID=two", "SID=three"]);
  });
});
