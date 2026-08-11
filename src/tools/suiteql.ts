import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { NetSuiteClient } from '../netsuite-client.js';

export function registerSuiteQLTools(server: McpServer, client: NetSuiteClient) {
  server.tool(
    'ns_runCustomSuiteQL',
    'Execute a custom SuiteQL query against NetSuite data. SuiteQL is a SQL-like query language for NetSuite records. Supports SELECT, WITH, UNION, and analytical functions. Returns query results as a JSON array.',
    {
      query: z.string().describe('SuiteQL query string. Example: SELECT id, companyName, email FROM customer WHERE datecreated >= TO_DATE(\'2024-01-01\') ORDER BY datecreated DESC'),
      limit: z.number().optional().default(100).describe('Maximum number of rows to return (default: 100, max: 1000)'),
      offset: z.number().optional().default(0).describe('Number of rows to skip for pagination (default: 0)'),
    },
    async ({ query, limit, offset }) => {
      try {
        const result = await client.post('/services/rest/query/v1/suiteql', {
          q: query,
        }, {
          limit: limit.toString(),
          offset: offset.toString(),
        });

        const rows = result?.items || result?.rows || [];
        const totalCount = result?.totalResults || rows.length;

        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              success: true,
              query,
              rowCount: Array.isArray(rows) ? rows.length : 0,
              totalResults: totalCount,
              offset,
              limit,
              columns: result?.columns || result?.links || undefined,
              data: rows,
            }, null, 2),
          }],
        };
      } catch (error) {
        return {
          content: [{ type: 'text' as const, text: `SuiteQL query error: ${(error as Error).message}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'ns_getSuiteQLMetadata',
    'Retrieve metadata about SuiteQL tables and columns available for querying. Use this to discover what tables exist and what columns they have before writing SuiteQL queries.',
    {
      tableName: z.string().optional().describe('Specific table name to get column details for. If omitted, returns a list of all available SuiteQL tables.'),
    },
    async ({ tableName }) => {
      try {
        let result: any;
        let description: string;

        if (tableName) {
          result = await client.post('/services/rest/query/v1/suiteql', {
            q: `SELECT * FROM OA_COLUMNS WHERE TABLE_NAME = '${tableName}' ORDER BY COLUMN_NAME`,
          }, { limit: '200' });
          description = `Columns for SuiteQL table '${tableName}'`;
        } else {
          result = await client.post('/services/rest/query/v1/suiteql', {
            q: "SELECT * FROM OA_TABLES ORDER BY TABLE_NAME",
          }, { limit: '500' });
          description = 'All available SuiteQL tables';
        }

        const rows = result?.items || [];

        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              success: true,
              description,
              tableName: tableName || '(all tables)',
              count: Array.isArray(rows) ? rows.length : 0,
              data: rows,
            }, null, 2),
          }],
        };
      } catch (error) {
        return {
          content: [{ type: 'text' as const, text: `SuiteQL metadata error: ${(error as Error).message}` }],
          isError: true,
        };
      }
    }
  );
}
