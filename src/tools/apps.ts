import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { NetSuiteClient } from '../netsuite-client.js';

export function registerAppTools(server: McpServer, client: NetSuiteClient) {
  server.tool(
    'ns_prompt_library_app',
    'Browse a library of pre-built prompt templates for common NetSuite operations. Returns categorized prompt templates that can be used as starting points for NetSuite queries and operations.',
    {
      category: z.string().optional().describe('Filter by category: financial, sales, purchasing, inventory, setup, analytics. If omitted, returns all categories.'),
    },
    async ({ category }) => {
      const library = {
        financial: [
          { name: 'Trial Balance', prompt: 'Run the trial balance report for the current period and summarize the key account balances.' },
          { name: 'Profit & Loss', prompt: 'Generate a profit and loss statement comparing this quarter vs last quarter, and highlight significant changes.' },
          { name: 'Balance Sheet', prompt: 'Show the balance sheet as of today and identify any unusual account balances.' },
          { name: 'AR Aging', prompt: 'Generate an A/R aging report and list all customers with invoices overdue by more than 60 days.' },
          { name: 'AP Aging', prompt: 'Generate an A/P aging report and identify vendors we need to pay urgently.' },
          { name: 'Cash Flow', prompt: 'Show cash inflows and outflows for the last 3 months, broken down by category.' },
        ],
        sales: [
          { name: 'Top Customers', prompt: 'List the top 10 customers by total sales revenue this year, with year-over-year comparison.' },
          { name: 'Sales by Item', prompt: 'Show sales by item for the last quarter, sorted by revenue. Flag items with declining sales.' },
          { name: 'Open Orders', prompt: 'List all open sales orders with their expected ship dates, and flag any that are overdue.' },
          { name: 'Customer Credit', prompt: 'Check credit limits and outstanding balances for all customers with overdue invoices.' },
        ],
        purchasing: [
          { name: 'Purchase Analysis', prompt: 'Show total purchases by vendor for this year, compared to last year.' },
          { name: 'Open POs', prompt: 'List all open purchase orders and their expected receipt dates.' },
          { name: 'Reorder Report', prompt: 'Identify inventory items below their reorder point and suggest purchase quantities.' },
        ],
        inventory: [
          { name: 'Inventory Status', prompt: 'Show current inventory levels for all items, flagging items below safety stock.' },
          { name: 'Inventory Valuation', prompt: 'Generate an inventory valuation report showing total value by item category.' },
          { name: 'Slow Moving', prompt: 'Identify inventory items with no sales movement in the last 90 days.' },
        ],
        setup: [
          { name: 'Account Structure', prompt: 'Show the chart of accounts with their types and current balances.' },
          { name: 'Subsidiary List', prompt: 'List all subsidiaries with their currencies and parent relationships.' },
          { name: 'User Roles', prompt: 'List all roles and their permission levels in the system.' },
        ],
        analytics: [
          { name: 'Custom Query Builder', prompt: 'Help me write a SuiteQL query to analyze [describe what you want to analyze].' },
          { name: 'Saved Search Finder', prompt: 'List all saved searches available and describe what each one does.' },
          { name: 'Data Export', prompt: 'Export [record type] data with specific fields for external analysis.' },
        ],
      };

      const categories = category
        ? { [category]: library[category as keyof typeof library] || [] }
        : library;

      const totalCount = Object.values(categories).reduce((sum, arr) => sum + arr.length, 0);

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            success: true,
            category: category || 'all',
            totalPrompts: totalCount,
            prompts: categories,
          }, null, 2),
        }],
      };
    }
  );

  server.tool(
    'ns_selector_app',
    'Interactive selector for NetSuite record types and common field names. Returns a list of valid record types and their key fields to help construct API calls. Use this when you are unsure which record type or field name to use.',
    {
      query: z.string().optional().describe('Search term to filter record types (e.g. "customer", "transaction", "item"). If omitted, returns all common record types.'),
    },
    async ({ query }) => {
      const recordTypes = [
        {
          type: 'customer',
          name: 'Customer',
          keyFields: ['id', 'entityId', 'companyName', 'email', 'phone', 'subsidiary', 'terms', 'creditLimit', 'balance'],
          description: 'Customer records - individuals or companies that purchase goods/services',
        },
        {
          type: 'salesOrder',
          name: 'Sales Order',
          keyFields: ['id', 'tranId', 'entity', 'trandate', 'status', 'total', 'subsidiary', 'department', 'location', 'item'],
          description: 'Sales order transactions - confirmed customer orders',
        },
        {
          type: 'invoice',
          name: 'Invoice',
          keyFields: ['id', 'tranId', 'entity', 'trandate', 'duedate', 'amountremaining', 'status', 'total'],
          description: 'Invoice transactions - billed sales to customers',
        },
        {
          type: 'purchaseOrder',
          name: 'Purchase Order',
          keyFields: ['id', 'tranId', 'entity', 'trandate', 'status', 'total', 'subsidiary', 'department'],
          description: 'Purchase order transactions - orders to vendors',
        },
        {
          type: 'vendor',
          name: 'Vendor',
          keyFields: ['id', 'entityId', 'companyName', 'email', 'phone', 'subsidiary', 'terms', 'balance'],
          description: 'Vendor records - suppliers or service providers',
        },
        {
          type: 'item',
          name: 'Item',
          keyFields: ['id', 'itemId', 'displayName', 'type', 'purchasePrice', 'basePrice', 'stockUnit', 'isInactive'],
          description: 'Item records - products and services (inventory, non-inventory, service, etc.)',
        },
        {
          type: 'employee',
          name: 'Employee',
          keyFields: ['id', 'entityId', 'firstName', 'lastName', 'email', 'phone', 'subsidiary', 'department', 'title'],
          description: 'Employee records',
        },
        {
          type: 'account',
          name: 'Account',
          keyFields: ['id', 'number', 'acctName', 'acctType', 'subsidiary', 'currency', 'balance'],
          description: 'General ledger accounts - chart of accounts',
        },
        {
          type: 'subsidiary',
          name: 'Subsidiary',
          keyFields: ['id', 'name', 'parent', 'currency', 'taxIdNum', 'isInactive'],
          description: 'Subsidiary records - legal entities in multi-subsidiary accounts',
        },
        {
          type: 'transaction',
          name: 'Transaction (Generic)',
          keyFields: ['id', 'tranId', 'type', 'entity', 'trandate', 'amount', 'account', 'subsidiary', 'department', 'status'],
          description: 'Generic transaction records - covers all transaction types (invoices, bills, journals, etc.)',
        },
        {
          type: 'department',
          name: 'Department',
          keyFields: ['id', 'name', 'parent', 'isInactive'],
          description: 'Department records for organizational tracking',
        },
        {
          type: 'location',
          name: 'Location',
          keyFields: ['id', 'name', 'parent', 'isInactive'],
          description: 'Location records for geographic tracking',
        },
        {
          type: 'classification',
          name: 'Class',
          keyFields: ['id', 'name', 'parent', 'isInactive'],
          description: 'Class records for dimensional tracking',
        },
      ];

      const filtered = query
        ? recordTypes.filter(r =>
            r.type.toLowerCase().includes(query.toLowerCase()) ||
            r.name.toLowerCase().includes(query.toLowerCase()) ||
            r.description.toLowerCase().includes(query.toLowerCase())
          )
        : recordTypes;

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            success: true,
            query: query || '(all)',
            count: filtered.length,
            recordTypes: filtered,
            hint: 'Use ns_getRecordTypeMetadata with the "type" value to get the complete field list for any record type.',
          }, null, 2),
        }],
      };
    }
  );
}
