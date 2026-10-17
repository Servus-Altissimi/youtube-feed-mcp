import { describe, it, expect } from "vitest";
import { videoId, channelRef, clamp, truncate, retry, feedTokens } from "../src/util.js";

describe("videoId", () => {
  it("accepts a bare id", () => expect(videoId("dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ"));
  it("extracts from watch url", () => expect(videoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5s")).toBe("dQw4w9WgXcQ"));
  it("extracts from youtu.be", () => expect(videoId("https://youtu.be/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ"));
  it("extracts from shorts", () => expect(videoId("https://www.youtube.com/shorts/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ"));
  it("rejects a 7-char string", () => expect(() => videoId("abcdefg")).toThrow());
  it("rejects a non-youtube host (SSRF)", () => expect(() => videoId("https://evil.com/watch?v=dQw4w9WgXcQ")).toThrow(/not a YouTube/));
  it("rejects a non-http scheme", () => expect(() => videoId("file:///etc/passwd")).toThrow());
});

describe("channelRef", () => {
  it("keeps a UC id", () => expect(channelRef("UC0000000000000000000000")).toEqual({ kind: "id", value: "UC0000000000000000000000" }));
  it("maps a handle to a url", () => expect(channelRef("@example").value).toContain("/@example"));
  it("rejects a foreign host", () => expect(() => channelRef("https://evil.com/@x")).toThrow(/not a YouTube/));
});

describe("clamp", () => {
  it("defaults when absent", () => expect(clamp(undefined, 1, 50, 20)).toBe(20));
  it("caps the top", () => expect(clamp(100000, 1, 50, 20)).toBe(50));
  it("floors the bottom", () => expect(clamp(0, 1, 50, 20)).toBe(1));
});

describe("retry", () => {
  it("returns on first success without delay", async () => {
    let calls = 0;
    const r = await retry(async () => { calls++; return "ok"; }, 3, 1000);
    expect(r).toBe("ok");
    expect(calls).toBe(1);
  });
  it("retries a transient failure then succeeds", async () => {
    let calls = 0;
    const r = await retry(async () => { if (++calls < 3) throw new Error("gated"); return calls; }, 5, 0);
    expect(r).toBe(3);
    expect(calls).toBe(3);
  });
  it("rethrows the last error after exhausting attempts", async () => {
    let calls = 0;
    await expect(retry(async () => { calls++; throw new Error(`boom ${calls}`); }, 3, 0)).rejects.toThrow("boom 3");
    expect(calls).toBe(3);
  });
  it("stops immediately when the error is not retryable", async () => {
    let calls = 0;
    const no = (e: unknown) => !/fatal/.test(String((e as Error).message));
    await expect(retry(async () => { calls++; throw new Error("fatal"); }, 5, 0, no)).rejects.toThrow("fatal");
    expect(calls).toBe(1);
  });
});

describe("feedTokens", () => {
  // Mirrors YouTube's view-model feed: a LockupView with content_id, and an overflow-menu sheet
  // whose listItems carry feedbackEndpoint tokens, labelled by title.
  const li = (title: string, token?: string) => ({
    listItemViewModel: {
      title: { content: title },
      rendererContext: { commandContext: { onTap: { innertubeCommand: token ? { feedbackEndpoint: { feedbackToken: token } } : {} } } },
    },
  });
  const lockup = (id: string, items: any[]) => ({
    content: { content_id: id, type: "LockupView", menu_on_tap: { payload: { panel: { sheet: { content: { listViewModel: { listItems: items } } } } } } },
  });
  const feed = { contents: { contents: [
    lockup("aaaaaaaaaaa", [li("Save to Watch Later"), li("Not interested", "tok-ni"), li("Don't recommend channel", "tok-chan")]),
    lockup("bbbbbbbbbbb", [li("Don't recommend channel", "tok-chan2")]),
    lockup("ccccccccccc", [li("Share")]),
  ] } };
  const map = feedTokens(feed);
  it("captures both tokens for a video, keyed by content id", () =>
    expect(map.get("aaaaaaaaaaa")).toEqual({ ni: "tok-ni", chan: "tok-chan" }));
  it("captures an item with only a channel token", () =>
    expect(map.get("bbbbbbbbbbb")).toEqual({ chan: "tok-chan2" }));
  it("skips items whose menu carries no feedback token", () =>
    expect(map.has("ccccccccccc")).toBe(false));
  it("returns an empty map for an empty feed", () =>
    expect(feedTokens({}).size).toBe(0));
  it("captures a shorts tile, keyed by its reel endpoint id", () => {
    const short = {
      type: "ShortsLockupView",
      on_tap_endpoint: { payload: { videoId: "ddddddddddd" } },
      menu_on_tap: { payload: { panel: { sheet: { content: { listViewModel: { listItems: [li("Not interested", "tok-short")] } } } } } },
    };
    expect(feedTokens({ contents: [short] }).get("ddddddddddd")).toEqual({ ni: "tok-short" });
  });
});

describe("truncate", () => {
  it("passes short text", () => expect(truncate("abc", 10)).toEqual({ text: "abc", truncated: false }));
  it("cuts long text", () => expect(truncate("abcdef", 3)).toEqual({ text: "abc", truncated: true }));
  it("keeps a surrogate pair whole", () => {
    const r = truncate("a\u{1F600}b", 2);
    expect(r.text).toBe("a\u{1F600}");
    expect([...r.text].length).toBe(2);
  });
});
