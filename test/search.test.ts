import { describe, it, expect } from "vitest";
import { searchFilters, searchItems } from "../src/innertube.js";

const text = (t: string) => ({ text: t });

describe("filters", () => {
  it("uses the names the library knows", () => {
    expect(searchFilters({ limit: 5, sort: "view_count", duration: "short", upload_date: "week", type: "channel" }))
      .toEqual({ prioritize: "popularity", duration: "under_three_mins", upload_date: "week", type: "channel" });
    expect(searchFilters({ limit: 5 })).toEqual({ type: "video" });
  });
});

describe("results", () => {
  const results = [
    { type: "Video", video_id: "dQw4w9WgXcQ", title: text("A video") },
    {
      type: "Channel", id: "UC0000000000000000000000", author: { name: "Chan" },
      // The library has these two swapped.
      subscriber_count: text("@chan"), video_count: text("7K subscribers"), description_snippet: text("About"),
    },
    {
      type: "LockupView", content_type: "PLAYLIST", content_id: "PL123",
      metadata: { title: text("A list"), metadata: { metadata_rows: [{ metadata_parts: [{ text: text("Chan") }] }] } },
    },
    { type: "LockupView", content_type: "COURSE", content_id: "PL456", metadata: { title: text("A course") } },
  ];
  const found = { results, videos: results.slice(0, 1) };
  it("finds videos by default", () => {
    expect(searchItems(found, { limit: 5 })).toMatchObject([{ id: "dQw4w9WgXcQ", title: "A video" }]);
  });
  it("finds channels", () => {
    expect(searchItems(found, { limit: 5, type: "channel" })).toEqual([{
      id: "UC0000000000000000000000", name: "Chan", handle: "@chan", subscribers: "7K subscribers",
      description: "About", url: "https://www.youtube.com/channel/UC0000000000000000000000",
    }]);
  });
  it("finds playlists", () => {
    expect(searchItems(found, { limit: 5, type: "playlist" })).toEqual([
      { id: "PL123", title: "A list", channel: "Chan", url: "https://www.youtube.com/playlist?list=PL123" },
      { id: "PL456", title: "A course", url: "https://www.youtube.com/playlist?list=PL456" },
    ]);
    expect(searchItems(found, { limit: 1, type: "playlist" })).toHaveLength(1);
  });
});
