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

/** The accounts in accounts.json, or one called "default" when there is no such file. */
export function loadAccounts(): AccountsConfig {
  const p = accountsPath();
  if (existsSync(p)) {
    try {
      const cfg = JSON.parse(readFileSync(p, "utf8"));
      const accounts = cfg?.accounts;
      if (accounts && typeof accounts === "object" && Object.keys(accounts).length) {
        const dflt = typeof cfg.default === "string" && accounts[cfg.default] ? cfg.default : Object.keys(accounts)[0];
        return { default: dflt, accounts };
      }
    } catch { /* malformed; fall back to implicit default */ }
  }
  return { default: "default", accounts: { default: {} } };
}

export function resolveAccount(cfg: AccountsConfig, name?: string): { name: string; account: Account } {
  const n = name ?? cfg.default;
  const account = cfg.accounts[n];
  if (!account) throw new Error(`unknown account '${n}'; configured: ${Object.keys(cfg.accounts).join(", ")}`);
  return { name: n, account };
}
