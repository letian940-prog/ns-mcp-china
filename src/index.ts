#!/usr/bin/env node

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { NetSuiteClient } from './netsuite-client.js';
import { registerRecordTools } from './tools/records.js';
import { registerSuiteQLTools } from './tools/suiteql.js';
import { registerSearchTools } from './tools/searches.js';
import { registerReportTools } from './tools/reports.js';
import { registerMetadataTools } from './tools/metadata.js';
import { registerAppTools } from './tools/apps.js';

async function main() {
  let client: NetSuiteClient;
  try {
    client = new NetSuiteClient();
  } catch (error) {
    console.error('Failed to initialize NetSuite client:', (error as Error).message);
    console.error('Please check your environment variables. See .env.example for required variables.');
    process.exit(1);
  }

  const server = new McpServer({
    name: 'ns-mcp-china',
    version: '1.0.0',
  });

  registerRecordTools(server, client);
  registerSuiteQLTools(server, client);
  registerSearchTools(server, client);
  registerReportTools(server, client);
  registerMetadataTools(server, client);
  registerAppTools(server, client);

  const transport = new StdioServerTransport();
  await server.connect(transport);

  console.error('NS MCP Tools China v1.0.0 started successfully');
  console.error('Connected to NetSuite account:', process.env.NS_ACCOUNT_ID);
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
