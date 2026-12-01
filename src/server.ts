import { AnchorClient } from "./anchorClient.js";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";

const config = loadConfig();
const anchor = new AnchorClient(config.anchorBaseUrl, config.anchorToken);
const app = createApp(config, anchor);

app.listen(config.port, config.host, () => {
  console.log(`anchor-mcp listening on ${config.host}:${config.port}`);
});
