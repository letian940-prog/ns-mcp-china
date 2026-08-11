import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { NetSuiteClient } from '../netsuite-client.js';

export function registerReportTools(server: McpServer, client: NetSuiteClient) {
  server.tool(
    'ns_listAllReports',
    'List all available financial and operational reports in NetSuite. Returns report IDs, names, and categories. Use the report ID with ns_runReport to execute.',
    {
      category: z.string().optional().describe('Filter by report category (e.g. financial, sales, purchasing, inventory). If omitted, returns all categories.'),
    },
    async ({ category }) => {
      try {
        let query = "SELECT id, name, category FROM OA_REPORTS";
        if (category) {
          query += ` WHERE category = '${category}'`;
        }
        query += " ORDER BY category, name";

        let rows: any[] = [];
        try {
          const result = await client.post('/services/rest/query/v1/suiteql', { q: query }, { limit: '500' });
          rows = result?.items || [];
        } catch {
          rows = [];
        }

        if (rows.length === 0) {
          const builtinReports = [
            { id: 'balance_sheet', name: 'Balance Sheet', category: 'financial' },
            { id: 'income_statement', name: 'Income Statement', category: 'financial' },
            { id: 'cash_flow', name: 'Statement of Cash Flows', category: 'financial' },
            { id: 'trial_balance', name: 'Trial Balance', category: 'financial' },
            { id: 'ar_aging', name: 'A/R Aging', category: 'sales' },
            { id: 'ap_aging', name: 'A/P Aging', category: 'purchasing' },
            { id: 'sales_by_customer', name: 'Sales by Customer', category: 'sales' },
            { id: 'sales_by_item', name: 'Sales by Item', category: 'sales' },
            { id: 'purchase_by_vendor', name: 'Purchases by Vendor', category: 'purchasing' },
            { id: 'inventory_status', name: 'Inventory Status', category: 'inventory' },
            { id: 'profit_loss', name: 'Profit & Loss', category: 'financial' },
            { id: 'general_ledger', name: 'General Ledger', category: 'financial' },
          ];
          const filtered = category
            ? builtinReports.filter(r => r.category === category)
            : builtinReports;
          rows = filtered;
        }

        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              success: true,
              count: rows.length,
              reports: rows,
            }, null, 2),
          }],
        };
      } catch (error) {
        return {
          content: [{ type: 'text' as const, text: `Error listing reports: ${(error as Error).message}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'ns_runReport',
    'Run a specific NetSuite report and return the results. Use ns_listAllReports to find available report IDs. Supports date range and filter parameters.',
    {
      reportId: z.string().describe('Report identifier (e.g. balance_sheet, income_statement, trial_balance, ar_aging, ap_aging)'),
      startDate: z.string().optional().describe('Start date for the report period (format: YYYY-MM-DD)'),
      endDate: z.string().optional().describe('End date for the report period (format: YYYY-MM-DD)'),
      subsidiary: z.string().optional().describe('Subsidiary internal ID filter'),
      department: z.string().optional().describe('Department internal ID filter'),
      additionalFilters: z.record(z.any()).optional().describe('Additional filter parameters as key-value pairs'),
    },
    async ({ reportId, startDate, endDate, subsidiary, department, additionalFilters }) => {
      try {
        let result: any;

        if (reportId === 'trial_balance' || reportId === 'balance_sheet' || reportId === 'income_statement' || reportId === 'profit_loss') {
          let query = '';
          if (reportId === 'trial_balance') {
            query = `
              SELECT
                a.accountnumber,
                a.acctname,
                COALESCE(SUM(CASE WHEN t.tranpostingsource = 'A' THEN t.amount ELSE 0 END), 0) AS debit,
                COALESCE(SUM(CASE WHEN t.tranpostingsource = 'B' THEN t.amount ELSE 0 END), 0) AS credit
              FROM account a
              LEFT JOIN transaction t ON a.id = t.account
              WHERE 1=1
            `;
          } else {
            query = `
              SELECT
                a.accountnumber,
                a.acctname,
                a.accounttype,
                COALESCE(SUM(t.amount), 0) AS balance
              FROM account a
              LEFT JOIN transaction t ON a.id = t.account
              WHERE 1=1
            `;
          }

          if (startDate) query += ` AND t.trandate >= TO_DATE('${startDate}')`;
          if (endDate) query += ` AND t.trandate <= TO_DATE('${endDate}')`;
          if (subsidiary) query += ` AND t.subsidiary = '${subsidiary}'`;
          if (department) query += ` AND t.department = '${department}'`;

          query += " GROUP BY a.accountnumber, a.acctname ORDER BY a.accountnumber";

          result = await client.post('/services/rest/query/v1/suiteql', { q: query }, { limit: '500' });
        } else if (reportId === 'ar_aging') {
          const query = `
            SELECT
              e.entityid AS customer,
              e.companyname,
              t.tranid AS invoice_number,
              t.trandate,
              t.amountremaining AS outstanding,
              CASE
                WHEN t.duedate < TRUNC(SYSDATE) - 90 THEN '91+'
                WHEN t.duedate < TRUNC(SYSDATE) - 60 THEN '61-90'
                WHEN t.duedate < TRUNC(SYSDATE) - 30 THEN '31-60'
                ELSE 'Current'
              END AS aging_bucket
            FROM transaction t
            JOIN entity e ON t.entity = e.id
            WHERE t.type = 'CustInvc'
              AND t.amountremaining > 0
              ${startDate ? `AND t.trandate >= TO_DATE('${startDate}')` : ''}
              ${endDate ? `AND t.trandate <= TO_DATE('${endDate}')` : ''}
              ${subsidiary ? `AND t.subsidiary = '${subsidiary}'` : ''}
            ORDER BY aging_bucket DESC, e.entityid
          `;
          result = await client.post('/services/rest/query/v1/suiteql', { q: query }, { limit: '500' });
        } else if (reportId === 'ap_aging') {
          const query = `
            SELECT
              e.entityid AS vendor,
              e.companyname,
              t.tranid AS bill_number,
              t.trandate,
              t.amountremaining AS outstanding,
              CASE
                WHEN t.duedate < TRUNC(SYSDATE) - 90 THEN '91+'
                WHEN t.duedate < TRUNC(SYSDATE) - 60 THEN '61-90'
                WHEN t.duedate < TRUNC(SYSDATE) - 30 THEN '31-60'
                ELSE 'Current'
              END AS aging_bucket
            FROM transaction t
            JOIN entity e ON t.entity = e.id
            WHERE t.type = 'VendBill'
              AND t.amountremaining > 0
              ${startDate ? `AND t.trandate >= TO_DATE('${startDate}')` : ''}
              ${endDate ? `AND t.trandate <= TO_DATE('${endDate}')` : ''}
              ${subsidiary ? `AND t.subsidiary = '${subsidiary}'` : ''}
            ORDER BY aging_bucket DESC, e.entityid
          `;
          result = await client.post('/services/rest/query/v1/suiteql', { q: query }, { limit: '500' });
        } else {
          let query = `
            SELECT * FROM transaction
            WHERE 1=1
            ${startDate ? `AND trandate >= TO_DATE('${startDate}')` : ''}
            ${endDate ? `AND trandate <= TO_DATE('${endDate}')` : ''}
            ${subsidiary ? `AND subsidiary = '${subsidiary}'` : ''}
            ${department ? `AND department = '${department}'` : ''}
            ORDER BY trandate DESC
          `;
          result = await client.post('/services/rest/query/v1/suiteql', { q: query }, { limit: '500' });
        }

        const rows = result?.items || [];

        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              success: true,
              reportId,
              parameters: { startDate, endDate, subsidiary, department, additionalFilters },
              rowCount: Array.isArray(rows) ? rows.length : 0,
              data: rows,
            }, null, 2),
          }],
        };
      } catch (error) {
        return {
          content: [{ type: 'text' as const, text: `Error running report ${reportId}: ${(error as Error).message}` }],
          isError: true,
        };
      }
    }
  );

  server.tool(
    'ns_report_filters_app',
    'Interactive helper: returns available filter options for NetSuite reports. Use this before running a report to discover valid values for subsidiaries, departments, date ranges, and other filter dimensions.',
    {
      reportId: z.string().optional().describe('Report identifier to get specific filters for. If omitted, returns all common filter dimensions.'),
    },
    async ({ reportId }) => {
      try {
        const filters: any = {
          dateRanges: [
            { label: 'Today', value: 'today' },
            { label: 'This Week', value: 'this_week' },
            { label: 'This Month', value: 'this_month' },
            { label: 'This Quarter', value: 'this_quarter' },
            { label: 'This Year', value: 'this_year' },
            { label: 'Last Month', value: 'last_month' },
            { label: 'Last Quarter', value: 'last_quarter' },
            { label: 'Last Year', value: 'last_year' },
            { label: 'Custom Range', value: 'custom' },
          ],
        };

        try {
          const subResult = await client.post('/services/rest/query/v1/suiteql', {
            q: "SELECT id, name FROM subsidiary WHERE isinactive = 'F' ORDER BY name",
          }, { limit: '100' });
          filters.subsidiaries = subResult?.items || [];
        } catch { filters.subsidiaries = []; }

        try {
          const deptResult = await client.post('/services/rest/query/v1/suiteql', {
            q: "SELECT id, name FROM department WHERE isinactive = 'F' ORDER BY name",
          }, { limit: '100' });
          filters.departments = deptResult?.items || [];
        } catch { filters.departments = []; }

        try {
          const locResult = await client.post('/services/rest/query/v1/suiteql', {
            q: "SELECT id, name FROM location WHERE isinactive = 'F' ORDER BY name",
          }, { limit: '100' });
          filters.locations = locResult?.items || [];
        } catch { filters.locations = []; }

        const reportSpecificFilters: Record<string, string[]> = {
          balance_sheet: ['subsidiary', 'department', 'location', 'asOfDate'],
          income_statement: ['subsidiary', 'department', 'location', 'startDate', 'endDate'],
          trial_balance: ['subsidiary', 'department', 'startDate', 'endDate'],
          ar_aging: ['subsidiary', 'asOfDate'],
          ap_aging: ['subsidiary', 'asOfDate'],
          sales_by_customer: ['subsidiary', 'startDate', 'endDate'],
          sales_by_item: ['subsidiary', 'startDate', 'endDate'],
        };

        if (reportId && reportSpecificFilters[reportId]) {
          filters.applicableFilters = reportSpecificFilters[reportId];
        } else {
          filters.commonFilters = ['subsidiary', 'department', 'location', 'startDate', 'endDate'];
        }

        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              success: true,
              reportId: reportId || '(all reports)',
              filters,
            }, null, 2),
          }],
        };
      } catch (error) {
        return {
          content: [{ type: 'text' as const, text: `Error getting report filters: ${(error as Error).message}` }],
          isError: true,
        };
      }
    }
  );
}
