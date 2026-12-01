import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";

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
export function readYoutubeCookie(src?: { cookie?: string; cookiesDb?: string }): string | undefined {
  if (src?.cookie) return src.cookie;
  if (!src?.cookiesDb && process.env.YOUTUBE_FEED_MCP_COOKIE) return process.env.YOUTUBE_FEED_MCP_COOKIE;
  const db = src?.cookiesDb ?? cookiesDbPath();
  if (!db || !existsSync(db)) return undefined;

  // A running Firefox holds a lock on the original.
  const dir = mkdtempSync(join(tmpdir(), "yfm-"));
  try {
    const copy = join(dir, "cookies.sqlite");
    copyFileSync(db, copy);
    if (existsSync(`${db}-wal`)) copyFileSync(`${db}-wal`, `${copy}-wal`);
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
    const conn = new DatabaseSync(copy, { readOnly: true });
    try {
      // YouTube embedded on other sites leaves a copy of each cookie per site; the header must not repeat them.
      const rows = conn.prepare("SELECT name, value FROM moz_cookies WHERE host LIKE '%youtube.com' AND originAttributes = ''").all() as Array<{ name: string; value: string }>;
      const auth = rows.filter((r) => keepCookie(r.name));
      return auth.length ? auth.map((r) => `${r.name}=${r.value}`).join("; ") : undefined;
    } finally { conn.close(); }
  } catch {
    return undefined;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
