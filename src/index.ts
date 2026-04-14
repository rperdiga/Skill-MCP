#!/usr/bin/env node

import { LISTEN_HOST, LISTEN_PORT, TRANSPORT } from './config.js';
import { startSkillMcpHttpServer } from './http-server.js';
import { log } from './util/logger.js';

async function main() {
  log('info', 'Starting Skill MCP Server', {
    host: LISTEN_HOST,
    port: LISTEN_PORT,
    transportMode: TRANSPORT,
  });

  await startSkillMcpHttpServer();
}

main().catch((error) => {
  log('error', 'Fatal error in main()', {
    error: error?.message,
    stack: error?.stack,
  });
  process.exit(1);
});
