import { describe, it, expect } from "vitest";
import { FakeSource, connect, payload } from "./helper.js";

describe("status", () => {
  it("reports library and auth", async () => {
    const c = await connect(new FakeSource());
    const r: any = await c.callTool({ name: "status", arguments: {} });
    expect(payload(r).session).toBe("ok");
  });
});

describe("accounts", () => {
  it("lists configured accounts and the default", async () => {
    const c = await connect(new FakeSource());
    const r: any = await c.callTool({ name: "accounts", arguments: {} });
    expect(payload(r)).toEqual({ names: ["default", "alt"], default: "default" });
  });
});

describe("search", () => {
  it("clamps limit to 50 in the handler", async () => {
    const fake = new FakeSource();
    const c = await connect(fake);
    await c.callTool({ name: "search", arguments: { query: "x", limit: 100000 } });
    const call = fake.calls.find((x) => x[0] === "search")![1] as any;
    expect(call.opts.limit).toBe(50);
  });
  it("passes filters through", async () => {
    const fake = new FakeSource();
    const c = await connect(fake);
    await c.callTool({ name: "search", arguments: { query: "x", type: "channel", sort: "view_count" } });
    const call = fake.calls.find((x) => x[0] === "search")![1] as any;
    expect(call.opts.type).toBe("channel");
    expect(call.opts.sort).toBe("view_count");
  });
});

describe("video_info bulk", () => {
  it("aligns results to inputs and isolates per-item failure", async () => {
    const c = await connect(new FakeSource());
    const r: any = await c.callTool({ name: "video_info", arguments: { ids: ["dQw4w9WgXcQ", "bad", "boomvideo00"] } });
    const out = payload(r);
    expect(out.results).toHaveLength(3);
    expect(out.results[0]).toMatchObject({ id: "dQw4w9WgXcQ", ok: true });
    expect(out.results[1]).toMatchObject({ id: "bad", ok: false });
    expect(out.results[2]).toMatchObject({ id: "boomvideo00", ok: false, error: "upstream boom" });
  });
  it("rejects more than 50 ids", async () => {
    const c = await connect(new FakeSource());
    const r: any = await c.callTool({ name: "video_info", arguments: { ids: Array(51).fill("dQw4w9WgXcQ") } });
    expect(r.isError).toBe(true);
  });
});

describe("transcript", () => {
  it("returns flat text by default", async () => {
    const c = await connect(new FakeSource());
    const r: any = await c.callTool({ name: "transcript", arguments: { ids: ["dQw4w9WgXcQ"] } });
    expect(payload(r).results[0].value.text).toBe("hi there");
  });
  it("fails each item loudly when not signed in", async () => {
    const fake = new FakeSource(); fake.signedIn = false;
    const c = await connect(fake);
    const r: any = await c.callTool({ name: "transcript", arguments: { ids: ["dQw4w9WgXcQ"] } });
    expect(payload(r).results[0].ok).toBe(false);
    expect(payload(r).results[0].error).toMatch(/Firefox|cookies_db|session/);
  });
});

describe("trending + channel + comments", () => {
  it("trending clamps", async () => {
    const fake = new FakeSource();
    const c = await connect(fake);
    await c.callTool({ name: "trending", arguments: { limit: 999 } });
    expect(fake.calls.find((x) => x[0] === "trending")![1]).toBe(50);
  });
  it("channel videos action", async () => {
    const c = await connect(new FakeSource());
    const r: any = await c.callTool({ name: "channel", arguments: { action: "videos", id: "UC0000000000000000000000" } });
    expect(payload(r).count).toBeGreaterThan(0);
  });
  it("comments rejects a non-youtube url", async () => {
    const c = await connect(new FakeSource());
    const r: any = await c.callTool({ name: "comments", arguments: { video: "https://evil.com/x" } });
    expect(r.isError).toBe(true);
  });
});

describe("personal feeds require sign-in", () => {
  for (const name of ["home_feed", "history"]) {
    it(`${name} fails loudly when signed out`, async () => {
      const fake = new FakeSource(); fake.signedIn = false;
      const c = await connect(fake);
      const r: any = await c.callTool({ name, arguments: {} });
      expect(r.isError).toBe(true);
      expect(r.content[0].text).toMatch(/Firefox|cookies_db|session/);
    });
  }
  it("subscriptions feed works when signed in", async () => {
    const c = await connect(new FakeSource());
    const r: any = await c.callTool({ name: "subscriptions", arguments: { action: "feed" } });
    expect(payload(r).count).toBeGreaterThan(0);
  });
  it("passes the chosen account through to the source", async () => {
    const fake = new FakeSource();
    const c = await connect(fake);
    await c.callTool({ name: "home_feed", arguments: { account: "alt" } });
    const call = fake.calls.find((x) => x[0] === "homeFeed")![1] as any;
    expect(call.account).toBe("alt");
  });
  it("library playlist_items needs an id", async () => {
    const c = await connect(new FakeSource());
    const r: any = await c.callTool({ name: "library", arguments: { action: "playlist_items" } });
    expect(r.isError).toBe(true);
  });
});

describe("writes are gated on confirm", () => {
  it("every preview names the account it would use", async () => {
    const fake = new FakeSource();
    const c = await connect(fake);
    const video = "dQw4w9WgXcQ";
    const writes = {
      rate: { video, rating: "like" }, subscribe: { channel: "@example", on: true }, comment: { video, text: "hi" },
      watch: { ids: [video] }, forget: { video }, not_interested: { video },
    };
    for (const [name, args] of Object.entries(writes)) {
      expect(payload(await c.callTool({ name, arguments: args })), name).toMatchObject({ dry_run: true, account: "default" });
      expect(payload(await c.callTool({ name, arguments: { ...args, account: "alt" } })).account, name).toBe("alt");
      const r: any = await c.callTool({ name, arguments: { ...args, account: "atl" } });
      expect(r.isError, name).toBe(true);
    }
    expect(fake.calls).toEqual([]);
  });
  it("a preview refuses what the write would refuse", async () => {
    const c = await connect(new FakeSource());
    const bad = {
      subscribe: { channel: "https://evil.com/@x", on: true },
      watch: { ids: ["dQw4w9WgXcQ", "https://evil.com/x"] },
    };
    for (const [name, args] of Object.entries(bad)) {
      const r: any = await c.callTool({ name, arguments: args });
      expect(r.isError, name).toBe(true);
    }
  });
  it("only a real true confirms", async () => {
    const fake = new FakeSource();
    const c = await connect(fake);
    for (const confirm of ["true", 1, false]) {
      await c.callTool({ name: "rate", arguments: { video: "dQw4w9WgXcQ", rating: "like", confirm } }).catch(() => {});
    }
    expect(fake.calls).toEqual([]);
  });
  it("rate without confirm previews and touches nothing", async () => {
    const fake = new FakeSource();
    const c = await connect(fake);
    const r: any = await c.callTool({ name: "rate", arguments: { video: "dQw4w9WgXcQ", rating: "like" } });
    expect(payload(r).dry_run).toBe(true);
    expect(fake.calls.find((x) => x[0] === "rate")).toBeUndefined();
  });
  it("rate with confirm calls the source and passes the account", async () => {
    const fake = new FakeSource();
    const c = await connect(fake);
    await c.callTool({ name: "rate", arguments: { video: "dQw4w9WgXcQ", rating: "dislike", account: "alt", confirm: true } });
    const call = fake.calls.find((x) => x[0] === "rate")![1] as any;
    expect(call).toMatchObject({ video: "dQw4w9WgXcQ", rating: "dislike", account: "alt" });
  });
  it("subscribe with confirm passes the raw channel ref through", async () => {
    const fake = new FakeSource();
    const c = await connect(fake);
    await c.callTool({ name: "subscribe", arguments: { channel: "@example", on: true, confirm: true } });
    const call = fake.calls.find((x) => x[0] === "subscribe")![1] as any;
    expect(call).toMatchObject({ channel: "@example", on: true });
  });
  it("comment rejects a non-youtube url", async () => {
    const c = await connect(new FakeSource());
    const r: any = await c.callTool({ name: "comment", arguments: { video: "https://evil.com/x", text: "hi", confirm: true } });
    expect(r.isError).toBe(true);
  });
  it("watch without confirm previews, with confirm marks each and passes account", async () => {
    const fake = new FakeSource();
    const c = await connect(fake);
    const dry: any = await c.callTool({ name: "watch", arguments: { ids: ["dQw4w9WgXcQ"] } });
    expect(payload(dry).dry_run).toBe(true);
    expect(fake.calls.find((x) => x[0] === "watch")).toBeUndefined();
    const r: any = await c.callTool({ name: "watch", arguments: { ids: ["dQw4w9WgXcQ", "bad"], account: "alt", confirm: true } });
    expect(payload(r).results[0]).toMatchObject({ id: "dQw4w9WgXcQ", ok: true });
    expect(payload(r).results[1]).toMatchObject({ id: "bad", ok: false });
    expect((fake.calls.find((x) => x[0] === "watch")![1] as any).account).toBe("alt");
  });
  it("forget with confirm fails loudly when signed out", async () => {
    const fake = new FakeSource(); fake.signedIn = false;
    const c = await connect(fake);
    const r: any = await c.callTool({ name: "forget", arguments: { video: "dQw4w9WgXcQ", confirm: true } });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/Firefox|cookies_db|session/);
  });
  it("not_interested without confirm previews and touches nothing", async () => {
    const fake = new FakeSource();
    const c = await connect(fake);
    const r: any = await c.callTool({ name: "not_interested", arguments: { video: "dQw4w9WgXcQ", scope: "channel" } });
    expect(payload(r)).toMatchObject({ dry_run: true, action: "block_channel" });
    expect(fake.calls.find((x) => x[0] === "notInterested")).toBeUndefined();
  });
  it("not_interested with confirm blocks the channel and passes scope and account", async () => {
    const fake = new FakeSource();
    const c = await connect(fake);
    const r: any = await c.callTool({ name: "not_interested", arguments: { video: "dQw4w9WgXcQ", scope: "channel", account: "alt", confirm: true } });
    expect(payload(r).action).toBe("block_channel");
    expect(fake.calls.find((x) => x[0] === "notInterested")![1]).toMatchObject({ video: "dQw4w9WgXcQ", scope: "channel", account: "alt" });
  });
  it("not_interested defaults to video scope", async () => {
    const fake = new FakeSource();
    const c = await connect(fake);
    await c.callTool({ name: "not_interested", arguments: { video: "dQw4w9WgXcQ", confirm: true } });
    expect((fake.calls.find((x) => x[0] === "notInterested")![1] as any).scope).toBe("video");
  });
});
