import { describe, it, expect } from "vitest";
import { FakeSource, connect } from "./helper.js";
import { TOOL_NAMES, WRITE_NAMES } from "../src/tools/index.js";

// A new tool belongs here once it has a test.
const TESTED = [
  "status", "search", "video_info", "transcript", "trending", "channel",
  "comments", "accounts", "home_feed", "history", "subscriptions", "library",
  "rate", "subscribe", "comment", "forget", "watch", "not_interested",
].sort();

describe("meta", () => {
  it("registered tools match the declared and tested set", async () => {
    const c = await connect(new FakeSource());
    const names = (await c.listTools()).tools.map((t) => t.name).sort();
    expect(names).toEqual([...TOOL_NAMES].sort());
    expect(names).toEqual(TESTED);
  });

  it("reads are read-only, writes are not", async () => {
    const c = await connect(new FakeSource());
    const writes = new Set<string>(WRITE_NAMES);
    for (const t of (await c.listTools()).tools)
      expect(t.annotations?.readOnlyHint, t.name).toBe(!writes.has(t.name));
  });
});
