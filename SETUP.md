# Setup: youtube-feed-mcp

Set this up for me. This is a Node MCP server for the watching side of YouTube: my
home feed, history, subscriptions, search and transcripts. Do the following from the
directory this file is in.

## 1. Prerequisites

- Node.js 22.13 or newer, with npm.
- For the personal feeds and transcripts, a Firefox profile that is signed in to
  YouTube. Search, video details and comments work without one.

## 2. Install

```sh
npm install
npm run build
```

## 3. Register

Ask me which Firefox profile to use. The server copies its `cookies.sqlite` and sends
only the sign-in cookies, to YouTube. Never print or copy a cookie value yourself.

Add a stdio server to the config of the MCP client I use:

```json
"youtube-feed": {
  "command": "/path/to/youtube-feed-mcp/bin/youtube-feed-mcp",
  "env": { "YOUTUBE_FEED_MCP_COOKIES_DB": "/path/to/profile/cookies.sqlite" }
}
```

Back up the config first and leave the other servers as they are. Use full paths.

## 4. Verify

Restart the client and call `status`, then `search`. If I gave you a profile, call
`home_feed` as well. Do not test `rate`, `subscribe`, `comment`, `watch`, `forget` or
`not_interested` with `confirm`: they change my account.

## More than one account

`README.md` describes `~/.config/youtube-feed-mcp/accounts.json`, which names several
accounts or channels and picks a default.
