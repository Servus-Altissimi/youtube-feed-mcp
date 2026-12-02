import { createRequire } from "node:module";
import { Innertube, type Types } from "youtubei.js";
import { readYoutubeCookie, cookiesDbPath } from "./cookies.js";
import { loadAccounts, resolveAccount, type Account, type AccountsConfig } from "./accounts.js";
import {
  type Source, type Page, type VideoItem, type VideoDetail, type TranscriptResult,
  type CommentItem, type ChannelInfo, type PlaylistItem, type StatusReport, type SearchOpts,
  type Rating, type WriteResult,
  NotSignedIn,
} from "./source.js";
import { channelRef, truncate, retry, feedTokens, type FeedTokens } from "./util.js";

const require = createRequire(import.meta.url);
const VERSION: string = require("youtubei.js/package.json").version;

const DESC_PREVIEW = 1200;
const MAX_PAGES = 5;

const txt = (x: any): string | undefined =>
  typeof x === "string" ? x : (x && typeof x.text === "string" ? x.text : undefined);

const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;

// The shape of an account response differs per client, so look everywhere.
function channelName(info: any): string | undefined {
  let found: string | undefined;
  const seen = new Set<object>();
  const walk = (o: any, d: number): void => {
    if (found || !o || d > 6 || typeof o !== "object" || seen.has(o)) return;
    seen.add(o);
    const n = txt(o.account_name) ?? txt(o.channel_title);
    if (n) { found = n; return; }
    for (const k of Object.keys(o)) walk(o[k], d + 1);
  };
  walk(info, 0);
  return found;
}

const idOk = (id: unknown): id is string => typeof id === "string" && id.length === 11;

// Playlist and channel lockups give a bare count ("178K") with no "views" word.
const isViews = (p: string) => /view/i.test(p) || /^[\d.,]+\s*[KMB]?$/i.test(p);
const isAge = (p: string) => /ago|hour|day|week|month|year|minute|second|streamed|\b20\d\d\b/i.test(p);

// Home, subscriptions and history.
function fromLockup(node: any): VideoItem | null {
  if (node?.content_type && node.content_type !== "VIDEO") return null;
  const id = node?.content_id;
  if (!idOk(id)) return null;
  const md = node?.metadata;
  const parts: string[] = [];
  for (const row of md?.metadata?.metadata_rows ?? [])
    for (const p of row?.metadata_parts ?? []) { const t = txt(p?.text); if (t) parts.push(t); }
  return {
    id,
    title: txt(md?.title) ?? "",
    channel: parts.find((p) => !isViews(p) && !isAge(p)) ?? "",
    views: parts.find(isViews),
    published: parts.find(isAge),
    url: watchUrl(id),
  };
}

// Shorts shelf tiles: the id sits on the reel endpoint and the card names no channel.
function fromShorts(node: any): VideoItem | null {
  const id = node?.on_tap_endpoint?.payload?.videoId;
  if (!idOk(id)) return null;
  const md = node?.overlay_metadata;
  return { id, title: txt(md?.primary_text) ?? "", channel: "", views: txt(md?.secondary_text), url: watchUrl(id) };
}

// Search results and related videos.
function normVideo(node: any): VideoItem | null {
  const id: string | undefined = node?.video_id ?? node?.id ?? node?.endpoint?.payload?.videoId ?? node?.on_select_endpoint?.payload?.videoId;
  if (!idOk(id)) return null;
  const dur = typeof node?.duration?.seconds === "number" ? node.duration.seconds : undefined;
  return {
    id,
    title: txt(node?.title) ?? "",
    channel: txt(node?.author?.name) ?? txt(node?.author) ?? txt(node?.short_byline_text) ?? "",
    channel_id: node?.author?.id,
    duration: dur,
    views: txt(node?.view_count) ?? txt(node?.short_view_count),
    published: txt(node?.published),
    url: watchUrl(id),
  };
}

/** The videos anywhere in a response, in order, each once. */
function collectVideos(root: any, limit: number): VideoItem[] {
  const out: VideoItem[] = [];
  const ids = new Set<string>();
  const seen = new Set<object>();
  const walk = (o: any): void => {
    if (out.length >= limit || o == null || typeof o !== "object" || seen.has(o)) return;
    seen.add(o);
    const v = o?.type === "LockupView" ? fromLockup(o) : o?.type === "ShortsLockupView" ? fromShorts(o) : normVideo(o);
    if (v && !ids.has(v.id)) { ids.add(v.id); out.push(v); return; }
    for (const k of Object.keys(o)) {
      const val = (o as Record<string, any>)[k];
      if (Array.isArray(val)) { for (const e of val) { if (out.length >= limit) break; walk(e); } }
      else if (val && typeof val === "object") walk(val);
    }
  };
  walk(root);
  return out;
}

function fromChannel(node: any): ChannelInfo {
  // The library reads the handle into subscriber_count and the subscribers into video_count.
  const counts = [txt(node.subscriber_count), txt(node.video_count)];
  return {
    id: node.id,
    name: txt(node.author?.name) ?? "",
    handle: counts.find((c) => c?.startsWith("@")),
    subscribers: counts.find((c) => /subscriber/i.test(c ?? "")),
    description: txt(node.description_snippet),
    url: `https://www.youtube.com/channel/${node.id}`,
  };
}

function fromPlaylist(node: any): PlaylistItem {
  const id = node?.content_id ?? node?.id ?? "";
  return {
    id,
    title: txt(node?.metadata?.title) ?? txt(node?.title) ?? "",
    channel: txt(node?.metadata?.metadata?.metadata_rows?.[0]?.metadata_parts?.[0]?.text),
    videos: typeof node?.video_count === "number" ? node.video_count : undefined,
    url: `https://www.youtube.com/playlist?list=${id}`,
  };
}

const DURATIONS = { short: "under_three_mins", medium: "three_to_twenty_mins", long: "over_twenty_mins" } as const;

export function searchFilters({ type = "video", sort, upload_date, duration }: SearchOpts): Types.SearchFilters {
  return {
    type,
    ...(sort && { prioritize: sort === "view_count" ? "popularity" : "relevance" }),
    ...(upload_date && { upload_date }),
    ...(duration && { duration: DURATIONS[duration] }),
  };
}

export function searchItems({ videos, results }: { videos: any[]; results: any[] }, { type, limit }: SearchOpts): Array<VideoItem | ChannelInfo | PlaylistItem> {
  if (type === "channel") return results.filter((n) => n.type === "Channel").slice(0, limit).map(fromChannel);
  if (type === "playlist") {
    return results.filter((n) => n.type === "LockupView" && n.content_type !== "VIDEO").slice(0, limit).map(fromPlaylist);
  }
  return collectVideos(videos, limit);
}

type Entry = { yt: Innertube; mode: "cookie" | "anon"; cookieDb?: string };

export class InnertubeSource implements Source {
  #config?: AccountsConfig;
  #sessions = new Map<string, Promise<Entry>>();
  // By `${account}:${videoId}`. A block needs the token of the feed that showed the video; the next feed differs.
  #feedTokens = new Map<string, FeedTokens>();

  // Read on first use, so that a mistake in the file reaches the caller and does not stop the server.
  get #accounts(): AccountsConfig {
    return this.#config ??= loadAccounts();
  }

  listAccounts(): { names: string[]; default: string } {
    return { names: Object.keys(this.#accounts.accounts), default: this.#accounts.default };
  }

  // Without a cookie the session is anonymous and only public tools work.
  async #session(accountName?: string): Promise<Entry> {
    const { name, account } = resolveAccount(this.#accounts, accountName);
    let session = this.#sessions.get(name);
    if (!session) {
      session = this.#open(account);
      this.#sessions.set(name, session);
      session.catch(() => this.#sessions.delete(name));
    }
    return session;
  }

  async #open(account: Account): Promise<Entry> {
    const cookie = readYoutubeCookie({ cookie: account.cookie, cookiesDb: account.cookies_db });
    if (!cookie) return { yt: await Innertube.create(), mode: "anon" };
    const yt = await Innertube.create({ cookie, account_index: account.account_index, on_behalf_of_user: account.on_behalf_of_user });
    return { yt, mode: "cookie", cookieDb: account.cookies_db ?? cookiesDbPath() };
  }

  #signedIn(e: Entry): boolean {
    return e.mode === "cookie";
  }

  async #yt(accountName?: string): Promise<Innertube> {
    return (await this.#session(accountName)).yt;
  }

  async #authed(accountName?: string): Promise<Innertube> {
    const e = await this.#session(accountName);
    if (!this.#signedIn(e)) throw new NotSignedIn();
    return e.yt;
  }

  async #as(accountName?: string): Promise<{ yt: Innertube; name: string }> {
    return { yt: await this.#authed(accountName), name: resolveAccount(this.#accounts, accountName).name };
  }

  async status(): Promise<StatusReport> {
    const report: StatusReport = { library: VERSION, session: "error", signed_in: false };
    let e: Entry;
    try {
      report.failed_step = "read accounts.json";
      const { names, default: active } = this.listAccounts();
      Object.assign(report, { accounts: names, active_account: active, failed_step: "create session" });
      e = await this.#session();
    } catch (err) { report.detail = String((err as Error).message); return report; }
    delete report.failed_step;
    report.session = "ok";
    report.signed_in = this.#signedIn(e);
    if (report.signed_in && e.mode === "cookie" && e.cookieDb) report.detail = `cookie auth from ${e.cookieDb}`;
    if (report.signed_in) {
      try {
        const info: any = await e.yt.account.getInfo();
        report.account = channelName(info) ?? "signed in";
      } catch { report.account = "signed in"; }
    }
    return report;
  }

  async search(query: string, opts: SearchOpts): Promise<Page<VideoItem | ChannelInfo | PlaylistItem>> {
    const yt = await this.#yt();
    const items = searchItems(await yt.search(query, searchFilters(opts)), opts);
    return { count: items.length, items };
  }

  async videoInfo(id: string, includeRelated: boolean): Promise<VideoDetail> {
    const yt = await this.#yt();
    const info: any = await yt.getInfo(id);
    const b = info.basic_info ?? {};
    const caption_languages: string[] = (info.captions?.caption_tracks ?? [])
      .map((t: any) => t?.language_code).filter(Boolean);
    let chapters;
    try {
      const ch = typeof info.getChapters === "function" ? info.getChapters() : undefined;
      if (Array.isArray(ch) && ch.length)
        chapters = ch.map((c: any) => ({ title: txt(c?.title) ?? "", start: Math.round((c?.time_range_start_millis ?? 0) / 1000) }));
    } catch { /* no chapters */ }
    const desc = truncate(b.short_description ?? "", DESC_PREVIEW);
    const detail: VideoDetail = {
      id: b.id ?? id,
      title: b.title ?? "",
      channel: b.author ?? "",
      channel_id: b.channel_id,
      duration: typeof b.duration === "number" ? b.duration : undefined,
      views: typeof b.view_count === "number" ? String(b.view_count) : undefined,
      published: b.start_timestamp ? String(b.start_timestamp) : undefined,
      url: watchUrl(b.id ?? id),
      description: desc.truncated ? desc.text + " ..." : desc.text,
      likes: typeof b.like_count === "number" ? b.like_count : undefined,
      category: b.category,
      tags: Array.isArray(b.tags) ? b.tags.slice(0, 15) : undefined,
      caption_languages,
      chapters,
      is_live: b.is_live,
    };
    if (includeRelated) detail.related = collectVideos({ contents: info.watch_next_feed }, 10);
    return detail;
  }

  async transcript(id: string, lang: string | undefined, format: "text" | "segments", maxChars: number, maxSegments: number): Promise<TranscriptResult> {
    const yt = await this.#yt();
    const info: any = await yt.getInfo(id);
    // Transcript requests are rate limited, so do not spend one on a video without captions.
    const absent = /no transcript|panel not found|disabled/i;
    if ((info.captions?.caption_tracks ?? []).length === 0) throw new Error("this video has no transcript");
    let tr: any;
    try {
      tr = await retry(() => info.getTranscript(), 3, 500, (e) => !absent.test(String((e as Error)?.message ?? e)));
    } catch (e) {
      const msg = String((e as Error).message ?? e);
      if (absent.test(msg)) throw new Error("this video has no transcript");
      throw new Error(`transcript temporarily unavailable (${msg.slice(0, 80)}); YouTube rate-gated this request, retry in a moment`);
    }
    if (lang) { try { tr = await tr.selectLanguage(lang); } catch { /* keep default */ } }
    const raw: any[] = tr?.transcript?.content?.body?.initial_segments ?? [];
    const segs = raw
      .filter((s) => txt(s?.snippet))
      .map((s) => ({ start: Math.round((Number(s.start_ms) || 0) / 1000), dur: Math.round(((Number(s.end_ms) || 0) - (Number(s.start_ms) || 0)) / 1000), text: txt(s.snippet)! }));
    const language = tr?.selectedLanguage ?? tr?.languages?.[0];
    if (format === "segments") {
      const cut = segs.slice(0, maxSegments);
      return { id, language, format, segments: cut, truncated: cut.length < segs.length };
    }
    const joined = segs.map((s) => s.text).join(" ");
    const t = truncate(joined, maxChars);
    return { id, language, format, text: t.text, truncated: t.truncated };
  }

  // YouTube retired the Trending page (FEtrending now 400s) and youtubei.js 17+ dropped getTrending.
  async trending(_limit: number): Promise<Page<VideoItem>> {
    throw new Error("YouTube retired the trending feed; use search with sort=view_count and upload_date=week instead");
  }

  async channelInfo(ref: string): Promise<ChannelInfo> {
    const yt = await this.#yt();
    const ch = await this.#channel(yt, ref);
    const meta: any = ch.metadata ?? {};
    const header: any = ch.header ?? {};
    const id = meta.external_id ?? header?.author?.id ?? "";
    return {
      id,
      name: meta.title ?? txt(header?.author?.name) ?? txt(header?.title) ?? "",
      handle: txt(header?.channel_handle),
      subscribers: txt(header?.subscribers) ?? txt(header?.subscriber_count),
      description: meta.description ? truncate(meta.description, DESC_PREVIEW).text : undefined,
      url: id ? `https://www.youtube.com/channel/${id}` : `https://www.youtube.com/`,
    };
  }

  async channelVideos(ref: string, limit: number): Promise<Page<VideoItem>> {
    const yt = await this.#yt();
    const ch = await this.#channel(yt, ref);
    let feed: any = ch;
    try { if (typeof ch.getVideos === "function") feed = await ch.getVideos(); } catch { /* use channel */ }
    const items = collectVideos(feed, limit);
    return { count: items.length, items };
  }

  async #channel(yt: Innertube, ref: string): Promise<any> {
    return yt.getChannel(await this.#channelId(yt, ref));
  }

  async #channelId(yt: Innertube, ref: string): Promise<string> {
    const r = channelRef(ref);
    if (r.kind === "id") return r.value;
    const ep: any = await yt.resolveURL(r.value);
    const id = ep?.payload?.browseId ?? ep?.metadata?.browseId;
    if (!id) throw new Error(`could not resolve channel: ${ref}`);
    return id;
  }

  async comments(video: string, limit: number, sort: "top" | "newest"): Promise<Page<CommentItem>> {
    const yt = await this.#yt();
    const res: any = await yt.getComments(video, sort === "newest" ? "NEWEST_FIRST" : "TOP_COMMENTS");
    const threads: any[] = res?.contents ?? [];
    const items: CommentItem[] = threads.slice(0, limit).map((th) => {
      const c = th?.comment ?? th;
      return {
        author: txt(c?.author?.name) ?? "",
        text: truncate(txt(c?.content) ?? "", 1000).text,
        likes: typeof c?.like_count === "number" ? c.like_count : undefined,
        published: txt(c?.published),
        replies: typeof th?.comment_replies_data?.reply_count === "number" ? th.comment_replies_data.reply_count : undefined,
      };
    });
    return { count: items.length, items };
  }

  async homeFeed(limit: number, account?: string): Promise<Page<VideoItem>> {
    const { yt, name } = await this.#as(account);
    return this.#paged(await yt.getHomeFeed(), limit, (f) => { this.#capture(f, name); return f; });
  }

  // `view` picks what to search on each page, since some feeds keep their contents private.
  async #paged(feed: any, limit: number, view: (f: any) => any = (f) => f): Promise<Page<VideoItem>> {
    const items: VideoItem[] = [];
    const ids = new Set<string>();
    for (let i = 0; i < MAX_PAGES && items.length < limit; i++) {
      if (i > 0) {
        if (!feed.has_continuation) break;
        feed = await feed.getContinuation();
      }
      for (const v of collectVideos(view(feed), limit))
        if (!ids.has(v.id) && items.length < limit) { ids.add(v.id); items.push(v); }
    }
    return { count: items.length, items };
  }

  #capture(feed: any, name: string): Map<string, FeedTokens> {
    const map = feedTokens(feed);
    for (const [vid, rec] of map) this.#feedTokens.set(`${name}:${vid}`, rec);
    return map;
  }

  async history(limit: number, account?: string): Promise<Page<VideoItem>> {
    const yt = await this.#authed(account);
    const res: any = await yt.getHistory();
    const items = collectVideos(res, limit);
    return { count: items.length, items };
  }

  async subscriptionChannels(limit: number, account?: string): Promise<Page<ChannelInfo>> {
    const yt = await this.#authed(account);
    const res: any = await (yt as any).getChannelsFeed?.();
    const chans: any[] = res?.channels ?? res?.contents ?? [];
    const items: ChannelInfo[] = chans.slice(0, limit).map((c) => {
      const id = c?.id ?? c?.author?.id ?? "";
      return { id, name: txt(c?.author?.name) ?? txt(c?.title) ?? "", url: id ? `https://www.youtube.com/channel/${id}` : "https://www.youtube.com/" };
    });
    return { count: items.length, items };
  }

  async subscriptionFeed(limit: number, account?: string): Promise<Page<VideoItem>> {
    const yt = await this.#authed(account);
    return this.#paged(await yt.getSubscriptionsFeed(), limit, (f) => f.videos);
  }

  async playlists(limit: number, account?: string): Promise<Page<PlaylistItem>> {
    const yt = await this.#authed(account);
    const res: any = await yt.getPlaylists();
    const pls: any[] = res?.playlists ?? res?.contents ?? [];
    const items = pls.slice(0, limit).map(fromPlaylist);
    return { count: items.length, items };
  }

  async playlistItems(id: string, limit: number, account?: string): Promise<Page<VideoItem>> {
    const yt = await this.#yt(account);
    return this.#paged(await yt.getPlaylist(id), limit, (f) => f.videos);
  }

  async liked(limit: number, account?: string): Promise<Page<VideoItem>> {
    await this.#authed(account);
    return this.playlistItems("LL", limit, account);
  }

  async watchLater(limit: number, account?: string): Promise<Page<VideoItem>> {
    await this.#authed(account);
    return this.playlistItems("WL", limit, account);
  }

  async rate(video: string, rating: Rating, account?: string): Promise<WriteResult> {
    const { yt, name } = await this.#as(account);
    // interact.like answers 400 on a cookie session; the video's own button works.
    const info: any = await yt.getInfo(video);
    try {
      if (rating === "like") await info.like();
      else if (rating === "dislike") await info.dislike();
      else await info.removeRating();
    } catch (e) {
      if (!/already (liked|disliked)/i.test(String((e as Error).message ?? e))) throw e;
    }
    return { action: `rate:${rating}`, target: video, account: name, detail: watchUrl(video) };
  }

  async subscribe(channel: string, on: boolean, account?: string): Promise<WriteResult> {
    const { yt, name } = await this.#as(account);
    const id = await this.#channelId(yt, channel);
    if (on) await yt.interact.subscribe(id);
    else await yt.interact.unsubscribe(id);
    return { action: on ? "subscribe" : "unsubscribe", target: id, account: name };
  }

  async comment(video: string, text: string, account?: string): Promise<WriteResult> {
    const { yt, name } = await this.#as(account);
    await yt.interact.comment(video, text);
    return { action: "comment", target: video, account: name, detail: watchUrl(video) };
  }

  async removeFromHistory(video: string, account?: string): Promise<WriteResult> {
    const { yt, name } = await this.#as(account);
    const hist: any = await yt.getHistory();
    await hist.removeVideo(video);
    return { action: "remove_from_history", target: video, account: name };
  }

  // A view without watch time hardly counts for recommendations.
  async watch(video: string, seconds: number | undefined, account?: string): Promise<WriteResult> {
    const { yt, name } = await this.#as(account);
    const info: any = await yt.getInfo(video);
    await info.addToWatchHistory();
    const dur = typeof info.basic_info?.duration === "number" ? info.basic_info.duration : undefined;
    // A live or unlisted-length video reports no duration; a minute still registers the view.
    const at = dur ? Math.min(seconds ?? dur, Math.max(1, dur - 1)) : (seconds ?? 60);
    await info.updateWatchTime(at);
    return { action: "watch", target: video, account: name, detail: `watched ${Math.round(at)}s` };
  }

  async notInterested(video: string, scope: "video" | "channel", account?: string): Promise<WriteResult> {
    const { yt, name } = await this.#as(account);
    const pick = (rec?: FeedTokens) => (scope === "channel" ? rec?.chan : rec?.ni);

    let token = pick(this.#feedTokens.get(`${name}:${video}`));
    for (let i = 0; i < 4 && !token; i++) {
      token = pick(this.#capture(await yt.getHomeFeed(), name).get(video));
    }
    if (!token) {
      throw new Error(`${video} is not in the current home feed; run home_feed to load current items, then block one from that list`);
    }
    const res: any = await yt.actions.execute("/feedback", { feedbackTokens: [token] });
    if (res?.data?.feedbackResponses?.[0]?.isProcessed === false) throw new Error("YouTube did not accept the feedback");
    return { action: scope === "channel" ? "block_channel" : "not_interested", target: video, account: name, detail: watchUrl(video) };
  }
}
