import { homedir } from "node:os";
import { join } from "node:path";
import { readFileSync, existsSync } from "node:fs";

/** One YouTube identity: a cookie source, and which login or channel in it. */
export interface Account {
  cookies_db?: string;
  cookie?: string;
  account_index?: number;
  /** The page id of a brand channel. */
  on_behalf_of_user?: string;
}

export interface AccountsConfig {
  default: string;
  accounts: Record<string, Account>;
}

export function accountsPath(): string {
  return process.env.YOUTUBE_FEED_MCP_ACCOUNTS ?? join(homedir(), ".config", "youtube-feed-mcp", "accounts.json");
}

/** The accounts in accounts.json, or one called "default" without that file. Throws on a file with a mistake in it:
 * guessing could send a write to the wrong account. */
export function loadAccounts(): AccountsConfig {
  const path = accountsPath();
  if (!existsSync(path)) return { default: "default", accounts: { default: {} } };
  const text = readFileSync(path, "utf8");
  let cfg: any;
  // The parser's own message quotes the file, which can hold a cookie.
  try { cfg = JSON.parse(text); } catch { throw new Error("accounts.json is not valid JSON"); }
  const names = Object.keys(cfg?.accounts ?? {});
  if (!names.length) throw new Error("accounts.json has no accounts");
  const dflt = cfg.default ?? names[0];
  if (!names.includes(dflt)) throw new Error(`the default in accounts.json is not one of its accounts: ${names.join(", ")}`);
  return { default: dflt, accounts: cfg.accounts };
}

export function resolveAccount(cfg: AccountsConfig, name = cfg.default): { name: string; account: Account } {
  if (!Object.hasOwn(cfg.accounts, name)) throw new Error(`unknown account '${name}'; configured: ${Object.keys(cfg.accounts).join(", ")}`);
  return { name, account: cfg.accounts[name] };
}
