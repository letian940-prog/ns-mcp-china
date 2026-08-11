import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { NetSuiteClient } from '../netsuite-client.js';

export function registerRecordTools(server: McpServer, client: NetSuiteClient) {
  server.tool(
    'ns_createRecord',
    'Create a new record in NetSuite. Returns the internal ID and URL of the created record. Common record types: customer, salesOrder, invoice, purchaseOrder, item, employee, vendor, account, transaction.',
    {
      recordType: z.string().describe('NetSuite record type, e.g. customer, salesOrder, invoice, purchaseOrder, vendor, item, employee'),
      data: z.record(z.any()).describe('Record field data as a JSON object. Keys are field names, values are the field values. Example: {"companyName":"Acme Corp","email":"info@acme.com","subsidiary":"1"}'),
    },
    async ({ recordType, data }) => {
      try {
        const result = await client.post(`/services/rest/record/v1/${recordType}`, data);
        const id = result?.id || 'unknown';
        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              success: true,
              recordType,
              id,
              message: `Record created successfully. Internal ID: ${id}`,
              url: `${client.getBaseUrl()}/app/common/entity/custjob.nl?id=${id}`,
            }, null, 2),
          }],
        };
      } catch (error) {
        return {
          content: [{ type: 'text' as const, text: `Error creating ${recordType}: ${(error as Error).message}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'ns_getRecord',
    'Retrieve a single record from NetSuite by its internal ID. Supports expanding sub-resources (sublists). Returns the full record data as JSON.',
    {
      recordType: z.string().describe('NetSuite record type, e.g. customer, salesOrder, invoice'),
      id: z.string().describe('Internal ID of the record'),
      expandSubResources: z.boolean().optional().default(false).describe('If true, expands sublists and sub-records in the response'),
      fields: z.string().optional().describe('Comma-separated list of specific fields to retrieve (e.g. "companyName,email,phone"). If omitted, returns all fields.'),
    },
    async ({ recordType, id, expandSubResources, fields }) => {
      try {
        const queryParams: Record<string, string> = {};
        if (expandSubResources) queryParams.expandSubResources = 'true';
        if (fields) queryParams.fields = fields;

        const result = await client.get(`/services/rest/record/v1/${recordType}/${id}`, queryParams);
        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({ success: true, recordType, id, data: result }, null, 2),
          }],
        };
      } catch (error) {
        return {
          content: [{ type: 'text' as const, text: `Error retrieving ${recordType} ${id}: ${(error as Error).message}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'ns_updateRecord',
    'Update an existing record in NetSuite. Only the fields provided in the data object will be updated (PATCH semantics). Returns success status.',
    {
      recordType: z.string().describe('NetSuite record type, e.g. customer, salesOrder, invoice'),
      id: z.string().describe('Internal ID of the record to update'),
      data: z.record(z.any()).describe('Record field data to update as a JSON object. Only provided fields will be modified. Example: {"email":"new@email.com","phone":"555-0100"}'),
    },
    async ({ recordType, id, data }) => {
      try {
        await client.patch(`/services/rest/record/v1/${recordType}/${id}`, data);
        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              success: true,
              recordType,
              id,
              message: `Record ${recordType} ${id} updated successfully.`,
            }, null, 2),
          }],
        };
      } catch (error) {
        return {
          content: [{ type: 'text' as const, text: `Error updating ${recordType} ${id}: ${(error as Error).message}` }],
          isError: true,
        };
      }
    }
  );
}
