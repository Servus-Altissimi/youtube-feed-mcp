import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { build } from "../src/server.js";
import {
  type Source, type Page, type VideoItem, type VideoDetail, type TranscriptResult,
  type CommentItem, type ChannelInfo, type StatusReport, type SearchOpts,
  type Rating, type WriteResult,
  NotSignedIn,
} from "../src/source.js";

const item = (id: string): VideoItem => ({
  id, title: `t-${id}`, channel: "chan", channel_id: "UC0000000000000000000000",
  duration: 100, views: "1K views", published: "1 day ago",
  url: `https://www.youtube.com/watch?v=${id}`,
});

const ids = (n: number) => Array.from({ length: n }, (_, i) => `vid${String(i).padStart(8, "0")}`);
const page = <T>(items: T[]): Page<T> => ({ count: items.length, items });

export class FakeSource implements Source {
  signedIn = true;
  calls: Array<[string, unknown]> = [];
  private rec<T>(name: string, arg: unknown, v: T): T { this.calls.push([name, arg]); return v; }
  private auth() { if (!this.signedIn) throw new NotSignedIn(); }

  async status(): Promise<StatusReport> { return { library: "test", session: "ok", signed_in: this.signedIn }; }

  async search(query: string, opts: SearchOpts): Promise<Page<VideoItem>> {
    return this.rec("search", { query, opts }, page(ids(opts.limit).map(item)));
  }

  async videoInfo(id: string, includeRelated: boolean): Promise<VideoDetail> {
    this.calls.push(["videoInfo", id]);
    if (id === "boomvideo00") throw new Error("upstream boom");
    return { ...item(id), description: "desc", caption_languages: ["en"], related: includeRelated ? [item("rel00000001")] : undefined };
  }

  async transcript(id: string, _lang: string | undefined, format: "text" | "segments"): Promise<TranscriptResult> {
    this.auth();
    return format === "segments"
      ? { id, format, segments: [{ start: 0, dur: 2, text: "hi" }], truncated: false }
      : { id, format, text: "hi there", truncated: false };
  }

  async trending(limit: number): Promise<Page<VideoItem>> {
    return this.rec("trending", limit, page(ids(limit).map(item)));
  }

  async channelInfo(ref: string): Promise<ChannelInfo> {
    return this.rec("channelInfo", ref, { id: "UC0000000000000000000000", name: "chan", url: "https://www.youtube.com/channel/UC0000000000000000000000" });
  }
  async channelVideos(ref: string, limit: number): Promise<Page<VideoItem>> {
    return this.rec("channelVideos", { ref, limit }, page(ids(limit).map(item)));
  }
  async comments(video: string, limit: number): Promise<Page<CommentItem>> {
    return this.rec("comments", { video, limit }, page(Array.from({ length: limit }, () => ({ author: "a", text: "c" } as CommentItem))));
  }
  async homeFeed(limit: number, account?: string): Promise<Page<VideoItem>> { this.auth(); return this.rec("homeFeed", { limit, account }, page(ids(limit).map(item))); }
  async history(limit: number, account?: string): Promise<Page<VideoItem>> { this.auth(); return this.rec("history", { limit, account }, page(ids(limit).map(item))); }
  async subscriptionChannels(limit: number, account?: string): Promise<Page<ChannelInfo>> { this.auth(); return this.rec("subscriptionChannels", { limit, account }, page([])); }
  async subscriptionFeed(limit: number, account?: string): Promise<Page<VideoItem>> { this.auth(); return this.rec("subscriptionFeed", { limit, account }, page(ids(limit).map(item))); }
  async playlists(limit: number, account?: string): Promise<Page<{ id: string; title: string; videos?: number; url: string }>> { this.auth(); return this.rec("playlists", { limit, account }, page([])); }
  async playlistItems(id: string, limit: number, account?: string): Promise<Page<VideoItem>> { return this.rec("playlistItems", { id, limit, account }, page(ids(limit).map(item))); }
  async liked(limit: number, account?: string): Promise<Page<VideoItem>> { this.auth(); return this.rec("liked", { limit, account }, page(ids(limit).map(item))); }
  async watchLater(limit: number, account?: string): Promise<Page<VideoItem>> { this.auth(); return this.rec("watchLater", { limit, account }, page(ids(limit).map(item))); }
  listAccounts(): { names: string[]; default: string } { return { names: ["default", "alt"], default: "default" }; }

  async rate(video: string, rating: Rating, account?: string): Promise<WriteResult> {
    this.auth(); return this.rec("rate", { video, rating, account }, { action: `rate:${rating}`, target: video, account: account ?? "default" });
  }
  async subscribe(channel: string, on: boolean, account?: string): Promise<WriteResult> {
    this.auth(); return this.rec("subscribe", { channel, on, account }, { action: on ? "subscribe" : "unsubscribe", target: channel, account: account ?? "default" });
  }
  async comment(video: string, text: string, account?: string): Promise<WriteResult> {
    this.auth(); return this.rec("comment", { video, text, account }, { action: "comment", target: video, account: account ?? "default" });
  }
  async removeFromHistory(video: string, account?: string): Promise<WriteResult> {
    this.auth(); return this.rec("removeFromHistory", { video, account }, { action: "remove_from_history", target: video, account: account ?? "default" });
  }
  async watch(video: string, seconds: number | undefined, account?: string): Promise<WriteResult> {
    this.auth(); return this.rec("watch", { video, seconds, account }, { action: "watch", target: video, account: account ?? "default" });
  }
  async notInterested(video: string, scope: "video" | "channel", account?: string): Promise<WriteResult> {
    this.auth(); return this.rec("notInterested", { video, scope, account }, { action: scope === "channel" ? "block_channel" : "not_interested", target: video, account: account ?? "default" });
  }
}

export async function connect(fake: Source): Promise<Client> {
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await build(fake).connect(st);
  const c = new Client({ name: "test", version: "0" });
  await c.connect(ct);
  return c;
}

export const payload = (r: any) => JSON.parse(r.content[0].text);
