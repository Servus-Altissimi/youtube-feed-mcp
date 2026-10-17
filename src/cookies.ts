import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { copyFileSync, existsSync, rmSync } from "node:fs";

/** The Firefox cookie file to read: $YOUTUBE_FEED_MCP_COOKIES_DB, else that of the profile firefox-mcp drives. */
export function cookiesDbPath(): string | undefined {
  if (process.env.YOUTUBE_FEED_MCP_COOKIES_DB) return process.env.YOUTUBE_FEED_MCP_COOKIES_DB;
  const dflt = join(homedir(), ".local", "share", "firefox-mcp", "clones", "default-release-1", "cookies.sqlite");
  return existsSync(dflt) ? dflt : undefined;
}

// Sending every youtube.com cookie overflows the request header (HTTP 413).
const AUTH_NAMES = new Set([
  "SID", "HSID", "SSID", "APISID", "SAPISID", "SIDCC", "LOGIN_INFO",
  "PREF", "YSC", "VISITOR_INFO1_LIVE", "VISITOR_PRIVACY_METADATA", "SOCS",
]);
const keepCookie = (name: string): boolean => name.startsWith("__Secure-") || AUTH_NAMES.has(name);

/** The sign-in cookies as a header, or undefined without a source. Never log what this returns. */
export async function readYoutubeCookie(src?: { cookie?: string; cookiesDb?: string }): Promise<string | undefined> {
  const raw = src?.cookie ?? process.env.YOUTUBE_FEED_MCP_COOKIE;
  if (raw) return raw;
  const db = src?.cookiesDb ?? cookiesDbPath();
  if (!db || !existsSync(db)) return undefined;

  // A running Firefox holds a lock on the original.
  const tmp = join(tmpdir(), `yfm-${process.pid}-${Date.now()}.sqlite`);
  const tmps = [tmp, `${tmp}-wal`];
  try {
    copyFileSync(db, tmp);
    if (existsSync(`${db}-wal`)) copyFileSync(`${db}-wal`, `${tmp}-wal`);
    const { DatabaseSync } = await import("node:sqlite");
    const conn = new DatabaseSync(tmp, { readOnly: true });
    try {
      // YouTube embedded on other sites leaves a copy of each cookie per site; the header must not repeat them.
      const rows = conn.prepare("SELECT name, value FROM moz_cookies WHERE host LIKE '%youtube.com' AND originAttributes = ''").all() as Array<{ name: string; value: string }>;
      const auth = rows.filter((r) => keepCookie(r.name));
      if (!auth.length) return undefined;
      return auth.map((r) => `${r.name}=${r.value}`).join("; ");
    } finally { conn.close(); }
  } catch {
    return undefined;
  } finally {
    for (const f of tmps) try { rmSync(f, { force: true }); } catch { /* ignore */ }
  }
}
