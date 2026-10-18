import { Innertube } from "youtubei.js";
import { readYoutubeCookie } from "./cookies.js";

/** Prints the channels and logins behind the default cookie, with the ids accounts.json needs. */
export async function listChannels(): Promise<void> {
  const cookie = await readYoutubeCookie();
  if (!cookie) {
    process.stderr.write("No cookie source found. Log into YouTube in the Firefox profile first, or set YOUTUBE_FEED_MCP_COOKIES_DB.\n");
    return;
  }
  const yt = await Innertube.create({ cookie });
  let info: any;
  try { info = await yt.account.getInfo(true); }
  catch (e) { process.stderr.write(`Could not fetch account list: ${(e as Error).message}\n`); return; }

  // Page ids are the long numbers somewhere in an item.
  const allIds = (o: any): string[] => {
    const ids = new Set<string>();
    const s = new Set<object>();
    const w = (x: any): void => {
      if (!x || typeof x !== "object" || s.has(x)) return;
      s.add(x);
      for (const k of Object.keys(x)) {
        const v = x[k];
        if (typeof v === "string" && /^\d{15,}$/.test(v)) ids.add(v);
        else if (Array.isArray(v)) v.forEach(w);
        else if (v && typeof v === "object") w(v);
      }
    };
    w(o);
    return [...ids];
  };

  const found: Array<{ name?: string; handle?: string; selected?: boolean; page_ids: string[] }> = [];
  const seen = new Set<object>();
  const walk = (o: any): void => {
    if (!o || typeof o !== "object" || seen.has(o)) return;
    seen.add(o);
    if (o.type === "AccountItem" || o.account_name !== undefined) {
      found.push({
        name: o.account_name?.text ?? o.accountName?.simpleText ?? o.accountName?.runs?.[0]?.text,
        handle: o.channel_handle?.text ?? o.channelHandle?.simpleText,
        selected: o.is_selected,
        page_ids: allIds(o),
      });
    }
    for (const k of Object.keys(o)) {
      const v = o[k];
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") walk(v);
    }
  };
  walk(info?.page ?? info);

  if (found.length) {
    process.stdout.write("Brand channels on the current login (use page_id as on_behalf_of_user):\n");
    process.stdout.write(JSON.stringify(found, null, 2) + "\n");
  }

  const findStr = (o: any, re: RegExp): string | undefined => {
    let r: string | undefined;
    const s = new Set<object>();
    const w = (x: any): void => {
      if (r || !x || typeof x !== "object" || s.has(x)) return;
      s.add(x);
      for (const k of Object.keys(x)) {
        const v = x[k];
        if (typeof v === "string" && re.test(v)) { r = v; return; }
        else if (Array.isArray(v)) v.forEach(w);
        else if (v && typeof v === "object") w(v);
      }
    };
    w(o);
    return r;
  };
  process.stdout.write("\nGoogle logins by account_index (use as account_index):\n");
  for (let i = 0; i < 5; i++) {
    try {
      const y = await Innertube.create({ cookie, account_index: i });
      const ai: any = await y.account.getInfo();
      const name = findStr(ai, /\S/) && (ai?.contents?.contents?.[0]?.account_name?.text);
      const nm = name ?? findStr(ai?.contents, /.+/);
      const email = findStr(ai, /^[^\s@]+@[^\s@]+\.[^\s@]+$/);
      process.stdout.write(`  ${i}: ${nm ?? "?"}${email ? ` <${email}>` : ""}\n`);
    } catch { process.stdout.write(`  ${i}: (no account at this index)\n`); break; }
  }
}
