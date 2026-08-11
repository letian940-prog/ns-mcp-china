import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { NetSuiteClient } from '../netsuite-client.js';

export function registerSearchTools(server: McpServer, client: NetSuiteClient) {
  server.tool(
    'ns_listSavedSearches',
    'List saved searches available in the NetSuite account. Returns search ID, name, and record type for each saved search. Use the search ID with ns_runSavedSearch to execute.',
    {
      recordType: z.string().optional().describe('Filter by record type (e.g. customer, transaction, item). If omitted, returns all saved searches.'),
      limit: z.number().optional().default(50).describe('Maximum number of results (default: 50)'),
    },
    async ({ recordType, limit }) => {
      try {
        let query = "SELECT id, title, recordtype FROM savedsearch";
        const conditions: string[] = [];
        if (recordType) {
          conditions.push(`recordtype = '${recordType}'`);
        }
        if (conditions.length > 0) {
          query += " WHERE " + conditions.join(" AND ");
        }
        query += " ORDER BY title";

        const result = await client.post('/services/rest/query/v1/suiteql', {
          q: query,
        }, { limit: limit.toString() });

        const rows = result?.items || [];

        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              success: true,
              totalFound: Array.isArray(rows) ? rows.length : 0,
              searches: rows,
            }, null, 2),
          }],
        };
      } catch (error) {
        return {
          content: [{ type: 'text' as const, text: `Error listing saved searches: ${(error as Error).message}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'ns_runSavedSearch',
    'Execute a saved search in NetSuite by its ID and return the results. Use ns_listSavedSearches to find available search IDs.',
    {
      searchId: z.string().describe('Internal ID of the saved search to run'),
      limit: z.number().optional().default(100).describe('Maximum number of rows to return (default: 100)'),
      offset: z.number().optional().default(0).describe('Rows to skip for pagination (default: 0)'),
    },
    async ({ searchId, limit, offset }) => {
      try {
        const result = await client.post(
          `/services/rest/query/v1/savedsearch/${searchId}`,
          {},
          { limit: limit.toString(), offset: offset.toString() }
        );

        const rows = result?.items || result?.rows || [];
        const columns = result?.columns || [];

        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              success: true,
              searchId,
              rowCount: Array.isArray(rows) ? rows.length : 0,
              columns,
              data: rows,
            }, null, 2),
          }],
        };
      } catch (error) {
        return {
          content: [{ type: 'text' as const, text: `Error running saved search ${searchId}: ${(error as Error).message}` }],
          isError: true,
        };
      }
    }
  );
}
