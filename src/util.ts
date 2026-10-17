const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
const HANDLE = /^@[A-Za-z0-9_.-]{1,30}$/;

const YT_HOSTS = new Set([
  "youtube.com", "www.youtube.com", "m.youtube.com",
  "music.youtube.com", "youtu.be", "www.youtu.be",
]);

function shortEcho(s: string): string {
  const one = [...s].slice(0, 60).join("");
  return one.length < s.length ? one + "..." : one;
}

/** A YouTube video id from a bare id or any watch/shorts/live/embed/youtu.be URL. Throws on anything else (no arbitrary fetch target). */
export function videoId(input: string): string {
  const s = input.trim();
  if (VIDEO_ID.test(s)) return s;
  let u: URL;
  try { u = new URL(s); } catch { throw new Error(`not a YouTube video id or URL: ${shortEcho(s)}`); }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error(`unsupported URL scheme: ${u.protocol}`);
  if (!YT_HOSTS.has(u.hostname)) throw new Error(`not a YouTube URL: ${u.hostname}`);
  let id = "";
  if (u.hostname.endsWith("youtu.be")) id = u.pathname.slice(1);
  else if (u.searchParams.get("v")) id = u.searchParams.get("v")!;
  else {
    const m = u.pathname.match(/^\/(?:shorts|live|embed)\/([^/?]+)/);
    if (m) id = m[1];
  }
  if (!VIDEO_ID.test(id)) throw new Error(`no video id in URL: ${shortEcho(s)}`);
  return id;
}

export type ChannelRef = { kind: "id"; value: string } | { kind: "url"; value: string };

/** A channel from a UC id, an @handle or a channel URL. Throws on anything else. */
export function channelRef(input: string): ChannelRef {
  const s = input.trim();
  if (CHANNEL_ID.test(s)) return { kind: "id", value: s };
  if (HANDLE.test(s)) return { kind: "url", value: `https://www.youtube.com/${s}` };
  let u: URL;
  try { u = new URL(s); } catch { throw new Error(`not a channel id, @handle or URL: ${shortEcho(s)}`); }
  if (!YT_HOSTS.has(u.hostname)) throw new Error(`not a YouTube URL: ${u.hostname}`);
  if (/^\/(channel\/UC[A-Za-z0-9_-]{22}|@[A-Za-z0-9_.-]+|c\/[^/]+|user\/[^/]+)/.test(u.pathname))
    return { kind: "url", value: u.toString() };
  throw new Error(`no channel in URL: ${shortEcho(s)}`);
}

export function clamp(n: number | undefined, lo: number, hi: number, dflt: number): number {
  if (n === undefined || !Number.isFinite(n)) return dflt;
  return Math.max(lo, Math.min(Math.trunc(n), hi));
}

/** Truncate by code point (keeps surrogate pairs whole). Returns the text and whether it was cut. */
export function truncate(s: string, max: number): { text: string; truncated: boolean } {
  const cp = [...s];
  if (cp.length <= max) return { text: s, truncated: false };
  return { text: cp.slice(0, max).join(""), truncated: true };
}

export interface FeedTokens { ni?: string; chan?: string }

const TITLE = (vm: any): string => String(vm?.title?.content ?? vm?.title?.text ?? (typeof vm?.title === "string" ? vm.title : ""));

// The tokens sit deep in the item's menu, on a path that changes.
function tokensUnder(node: any): FeedTokens {
  const rec: FeedTokens = {};
  const seen = new Set<any>();
  const walk = (o: any): void => {
    if (!o || typeof o !== "object" || seen.has(o)) return;
    seen.add(o);
    if (Array.isArray(o.listItems)) {
      for (const li of o.listItems) {
        const vm = li?.listItemViewModel;
        const token = vm?.rendererContext?.commandContext?.onTap?.innertubeCommand?.feedbackEndpoint?.feedbackToken;
        if (!token) continue;
        const label = TITLE(vm);
        if (/recommend/i.test(label)) rec.chan = token;
        else if (/not interested/i.test(label)) rec.ni = token;
      }
    }
    for (const k of Object.keys(o)) {
      const v = o[k];
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") walk(v);
    }
  };
  walk(node);
  return rec;
}

/** The "not interested" (ni) and "don't recommend channel" (chan) tokens of a home feed, by video id. */
export function feedTokens(feed: any): Map<string, FeedTokens> {
  const out = new Map<string, FeedTokens>();
  const seen = new Set<any>();
  const walk = (node: any): void => {
    if (!node || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    // Shorts tiles carry no top-level id; it sits on the reel endpoint, beside the menu.
    const id = node.content_id ?? node.contentId ?? node.video_id ?? node.videoId ??
      (node.type === "ShortsLockupView" ? node.on_tap_endpoint?.payload?.videoId : undefined);
    if (typeof id === "string" && id.length === 11) {
      const rec = tokensUnder(node);
      if (rec.ni || rec.chan) out.set(id, { ...out.get(id), ...rec });
    }
    for (const k of Object.keys(node)) {
      const v = node[k];
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") walk(v);
    }
  };
  walk(feed);
  return out;
}

/** Run `op`, retrying up to `attempts` times total on failure with exponential backoff from `baseMs`.
 * `retryable` gates which errors are worth another try (default: all); the last error is rethrown. */
export async function retry<T>(
  op: () => Promise<T>,
  attempts: number,
  baseMs: number,
  retryable: (e: unknown) => boolean = () => true,
): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await op();
    } catch (e) {
      last = e;
      if (i === attempts - 1 || !retryable(e)) break;
      await new Promise((r) => setTimeout(r, baseMs * 2 ** i));
    }
  }
  throw last;
}
