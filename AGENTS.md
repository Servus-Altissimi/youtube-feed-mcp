# Notes for agents

To install the server for someone, follow `SETUP.md`. This file is for changing it.

- `src/tools/index.ts` has the tools: it checks arguments, clamps limits and previews
  writes. `src/innertube.ts` talks to YouTube and shortens what comes back.
  `src/accounts.ts` and `src/cookies.ts` decide who is signed in.
- `Source` in `src/source.ts` is the seam. Tests use the fake in `test/helper.ts`.
- A write acts only with `confirm: true`. Without it, return `preview`, which names the
  account. Put a new one in `WRITE_NAMES`.
- Never test a write against a real account.
- Cookie values never go into output, errors or logs. That includes the messages of a
  JSON parser, which quote the file.
- A mistake in `accounts.json` is an error. Do not fall back to another account.
- A video or channel from a caller goes through `videoId` or `channelRef`. Never fetch
  one that did not.
- YouTube.js ignores filters it does not know, so check its types after an update.
- The page structure changes often. The functions that read it look for what they need
  and leave out what they cannot find.
- stdout belongs to the client. Log to stderr only.
- Fixtures use made-up channels. Keep real ones out.

Before you are done:

```sh
npx tsc --noEmit
npm test
```
