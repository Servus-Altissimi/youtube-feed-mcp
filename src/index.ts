import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { build } from "./server.js";

const cmd = process.argv[2];

if (cmd === "channels") {
  const { listChannels } = await import("./channels.js");
  await listChannels();
} else if (cmd === "status") {
  const { InnertubeSource } = await import("./innertube.js");
  process.stdout.write(JSON.stringify(await new InnertubeSource().status(), null, 2) + "\n");
} else {
  await build().connect(new StdioServerTransport());
}
