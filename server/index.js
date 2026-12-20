import { loadConfig } from './config.js';
import { createApp } from './app.js';

const config = loadConfig();
const { app } = createApp(config);

const server = app.listen(config.port, () => {
  console.log(`SakshiChain server listening on http://localhost:${config.port} (env=${config.nodeEnv}, seedDemo=${config.seedDemo}, ackTimeoutMin=${config.ackTimeoutMin})`);
});

process.on('SIGTERM', () => {
  server.close(() => process.exit(0));
});
process.on('SIGINT', () => {
  server.close(() => process.exit(0));
});
