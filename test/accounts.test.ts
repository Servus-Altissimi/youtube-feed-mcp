import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { loadAccounts, resolveAccount } from "../src/accounts.js";
import { InnertubeSource } from "../src/innertube.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "yfm-test-"));
  vi.stubEnv("YOUTUBE_FEED_MCP_ACCOUNTS", join(dir, "accounts.json"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true });
});

const accounts = (text: string) => writeFileSync(join(dir, "accounts.json"), text);

describe("accounts.json", () => {
  it("is optional", () => expect(loadAccounts()).toEqual({ default: "default", accounts: { default: {} } }));
  it("takes the first account when none is the default", () => {
    accounts('{ "accounts": { "main": {}, "alt": {} } }');
    expect(loadAccounts().default).toBe("main");
  });
  it("is refused when it is broken, so nothing runs on another account", () => {
    for (const text of ["{ not json", "{}", '{ "accounts": {} }', '{ "default": "mian", "accounts": { "main": {} } }']) {
      accounts(text);
      expect(() => loadAccounts(), text).toThrow("accounts.json");
    }
  });
  it("knows only the names in it", () => {
    accounts('{ "accounts": { "main": {} } }');
    expect(resolveAccount(loadAccounts()).name).toBe("main");
    for (const name of ["alt", "", "constructor"])
      expect(() => resolveAccount(loadAccounts(), name), name).toThrow("unknown account");
  });
  it("reports a mistake through status", async () => {
    accounts('{ "accounts": { "main": { "cookie": SID=private } } }');
    const report = await new InnertubeSource().status();
    expect(report).toMatchObject({ session: "error", failed_step: "read accounts.json" });
    expect(report.detail).toBe("accounts.json is not valid JSON");
  });
});
