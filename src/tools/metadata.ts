import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { NetSuiteClient } from '../netsuite-client.js';

export function registerMetadataTools(server: McpServer, client: NetSuiteClient) {
  server.tool(
    'ns_getRecordTypeMetadata',
    'Retrieve metadata for a NetSuite record type: available fields, field types, required fields, and sublist definitions. Use this before creating or updating records to discover valid field names.',
    {
      recordType: z.string().describe('NetSuite record type to get metadata for (e.g. customer, salesOrder, invoice, purchaseOrder, item, employee, vendor)'),
    },
    async ({ recordType }) => {
      try {
        const result = await client.get(`/services/rest/metadata-catalog/record/${recordType}`, {
          select: recordType,
        });

        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              success: true,
              recordType,
              metadata: result,
            }, null, 2),
          }],
        };
      } catch (error) {
        return {
          content: [{ type: 'text' as const, text: `Error getting metadata for ${recordType}: ${(error as Error).message}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'ns_getSubsidiaries',
    'List all subsidiaries in the NetSuite account. Returns subsidiary IDs, names, currencies, and parent subsidiary relationships.',
    {
      includeInactive: z.boolean().optional().default(false).describe('Include inactive subsidiaries in results'),
    },
    async ({ includeInactive }) => {
      try {
        const queryParams: Record<string, string> = { limit: '200' };
        if (!includeInactive) queryParams.filter = 'isinactive eq false';

        const result = await client.get('/services/rest/record/v1/subsidiary', queryParams);

        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              success: true,
              count: result?.items?.length || 0,
              subsidiaries: result?.items || [],
            }, null, 2),
          }],
        };
      } catch (error) {
        return {
          content: [{ type: 'text' as const, text: `Error getting subsidiaries: ${(error as Error).message}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'ns_getAccountingBooks',
    'List all accounting books in the NetSuite account. Returns book IDs, names, types (primary, secondary), and associated currencies. Useful for multi-book accounting setups.',
    {},
    async () => {
      try {
        const result = await client.get('/services/rest/record/v1/accountingBook', { limit: '100' });

        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              success: true,
              count: result?.items?.length || 0,
              accountingBooks: result?.items || [],
            }, null, 2),
          }],
        };
      } catch (error) {
        return {
          content: [{ type: 'text' as const, text: `Error getting accounting books: ${(error as Error).message}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'ns_getAccountingContexts',
    'List all accounting contexts in the NetSuite account. Accounting contexts define currency and exchange rate settings for multi-currency operations.',
    {},
    async () => {
      try {
        const result = await client.get('/services/rest/record/v1/accountingContext', { limit: '100' });

        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              success: true,
              count: result?.items?.length || 0,
              accountingContexts: result?.items || [],
            }, null, 2),
          }],
        };
      } catch (error) {
        return {
          content: [{ type: 'text' as const, text: `Error getting accounting contexts: ${(error as Error).message}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'ns_getNexusIds',
    'List all nexus (tax jurisdiction) records in the NetSuite account. Nexus defines tax authorities and jurisdictions for different countries/states. Essential for tax compliance and VAT/GST handling.',
    {
      country: z.string().optional().describe('Filter by country code (e.g. CN, US, GB). If omitted, returns all nexus records.'),
    },
    async ({ country }) => {
      try {
        let query = "SELECT id, name, country, jurisdictiontype, taxagency FROM taxNexus";
        if (country) {
          query += ` WHERE country = '${country}'`;
        }
        query += " ORDER BY country, name";

        const result = await client.post('/services/rest/query/v1/suiteql', { q: query }, { limit: '200' });
        const rows = result?.items || [];

        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              success: true,
              count: Array.isArray(rows) ? rows.length : 0,
              nexusRecords: rows,
            }, null, 2),
          }],
        };
      } catch (error) {
        return {
          content: [{ type: 'text' as const, text: `Error getting nexus records: ${(error as Error).message}` }],
          isError: true,
        };
      }
    }
  );
}
