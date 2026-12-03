# youtube-feed-mcp

MCP server for the watching side of YouTube.

It reads your home feed, history, subscriptions and playlists, searches, and fetches video details, comments and transcripts, for as many accounts as you have. With your confirmation it can also like, subscribe, comment and tune your recommendations.

It uses the private API of YouTube's own site through [YouTube.js](https://github.com/LuanRT/YouTube.js), so there is no API key and no quota. This is an unofficial tool. It is not made or supported by YouTube, and a change on their side can break it.

## Install

You need Node.js 22.13 or newer, and for anything personal a Firefox profile that is signed in to YouTube.

```sh
git clone https://github.com/Servus-Altissimi/youtube-feed-mcp.git
cd youtube-feed-mcp
npm install
npm run build
claude mcp add --scope user youtube-feed --env YOUTUBE_FEED_MCP_COOKIES_DB=/path/to/profile/cookies.sqlite -- "$PWD/bin/youtube-feed-mcp"
```

To have an agent set it up, point it at [`SETUP.md`](SETUP.md).

## Tools

These work without an account:

| Tool | |
|---|---|
| `search` | Videos, channels or playlists, by length, date and popularity |
| `video_info` | Up to 50 videos: details, chapters, caption languages, related videos |
| `channel` | A channel's details or recent uploads |
| `comments` | Comments on a video, top or newest |
| `status` | Whether YouTube answers, and who is signed in |
| `accounts` | The accounts you set up |

These need the sign-in:

| Tool | |
|---|---|
| `home_feed` | Your recommendations |
| `history` | What you watched |
| `subscriptions` | New uploads, or the channels themselves |
| `library` | Playlists, liked videos and watch later |
| `transcript` | Up to 50 transcripts, as text or with times |

And these change your account:

| Tool | |
|---|---|
| `rate` | Like, dislike, or take either back |
| `subscribe` | Subscribe or unsubscribe |
| `comment` | Post a public comment |
| `watch` | Mark videos as watched |
| `forget` | Take a video out of your history |
| `not_interested` | Hide a video in your home feed, or its whole channel |

Those last six only act with `confirm: true`. Without it they return a preview that says what would happen, to what, and on which account.

## Signing in

There is no login. The server copies `cookies.sqlite` from your Firefox profile, takes the sign-in cookies for YouTube from the copy, and deletes it. The cookies are sent to YouTube only, and no tool returns them. Whoever can call the server can act as you on YouTube, so give it only to agents you trust.

| Variable | Effect | Default |
|---|---|---|
| `YOUTUBE_FEED_MCP_COOKIES_DB` | The `cookies.sqlite` to read | that of the `default-release-1` profile of firefox-mcp |
| `YOUTUBE_FEED_MCP_COOKIE` | A cookie header to use instead of a file | |
| `YOUTUBE_FEED_MCP_ACCOUNTS` | The accounts file | `~/.config/youtube-feed-mcp/accounts.json` |

## Several accounts

Name them in `~/.config/youtube-feed-mcp/accounts.json`:

```json
{
  "default": "main",
  "accounts": {
    "main": {},
    "second": { "cookies_db": "/path/to/other-profile/cookies.sqlite", "account_index": 1 },
    "band": { "on_behalf_of_user": "100000000000000000000" }
  }
}
```

`account_index` picks one of several Google logins in the same profile, and `on_behalf_of_user` a brand channel by its page id. An account without `cookies_db` uses the default cookies. This prints both numbers, along with the names and addresses they belong to:

```sh
bin/youtube-feed-mcp channels
```

Every personal tool then takes an `account`. A mistake in the file is an error, so a write never lands on another account than the one you named.

## Good to know

- Start it with `bin/youtube-feed-mcp`, or give `node` the option `--max-http-header-size=65536`. YouTube's replies to a signed-in session have larger headers than Node accepts by default.
- YouTube limits transcripts. The server tries three times and then says so.
- YouTube blocks many datacenter addresses, so run it at home.

## Development

```sh
npm test                       # offline, against a fake
npm run build
bin/youtube-feed-mcp status    # asks the real site
```
