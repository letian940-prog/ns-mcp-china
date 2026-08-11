# NS MCP Tools China

NetSuite ERP MCP server for China region. Provides 17 tools for record CRUD, SuiteQL queries, saved searches, financial reports, and metadata discovery via NetSuite REST API (SuiteTalk).

## Features

- **Record CRUD** — Create, read, and update any NetSuite record type
- **SuiteQL** — Execute custom SQL-like queries and discover available tables/columns
- **Saved Searches** — List and run existing saved searches
- **Financial Reports** — Trial balance, P&L, balance sheet, AR/AP aging, and more
- **Metadata Discovery** — Get record type schemas, subsidiaries, accounting books, nexus/tax info
- **Interactive Helpers** — Prompt library and record type selector for guided usage

## Prerequisites

### 1. Node.js

Requires Node.js >= 18.0.0 (uses built-in `fetch` and `crypto`).

### 2. NetSuite Integration Setup

You need OAuth 1.0a Token-Based Authentication (TBA) credentials:

1. **Create an Integration** in NetSuite:
   - Go to **Setup > Integration > Manage Integrations > New**
   - Name it (e.g. "MCP Server")
   - Enable **Token-Based Authentication**
   - Save and copy the **Consumer Key** and **Consumer Secret**

2. **Create an Access Token**:
   - Go to **Setup > Users/Roles > Access Tokens > New**
   - Select the integration and a role with appropriate permissions
   - Save and copy the **Token ID** and **Token Secret**

3. **Note your Account ID**:
   - Found in **Setup > Company > Company Information**
   - Format: `1234567_SB1` (production) or `1234567_SB2` (sandbox)

## Installation

### Option A: npx (no install required)

```bash
npx ns-mcp-china
```

### Option B: global install

```bash
npm install -g ns-mcp-china
ns-mcp-china
```

### Option C: build from source

```bash
git clone https://github.com/yourname/ns-mcp-china.git
cd ns-mcp-china
npm install
npm run build
node dist/index.js
```

## Configuration

### WorkBuddy

Add to `~/.workbuddy/mcp.json`:

```json
{
  "mcpServers": {
    "ns-mcp-china": {
      "command": "npx",
      "args": ["ns-mcp-china"],
      "env": {
        "NS_ACCOUNT_ID": "YOUR_ACCOUNT_ID",
        "NS_CONSUMER_KEY": "YOUR_CONSUMER_KEY",
        "NS_CONSUMER_SECRET": "YOUR_CONSUMER_SECRET",
        "NS_TOKEN_ID": "YOUR_TOKEN_ID",
        "NS_TOKEN_SECRET": "YOUR_TOKEN_SECRET"
      },
      "description": "NetSuite ERP MCP for China region"
    }
  }
}
```

Then in WorkBuddy: **Connectors > Custom Connector > Trust**.

### Claude Desktop

Add to `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows):

```json
{
  "mcpServers": {
    "ns-mcp-china": {
      "command": "npx",
      "args": ["ns-mcp-china"],
      "env": {
        "NS_ACCOUNT_ID": "YOUR_ACCOUNT_ID",
        "NS_CONSUMER_KEY": "YOUR_CONSUMER_KEY",
        "NS_CONSUMER_SECRET": "YOUR_CONSUMER_SECRET",
        "NS_TOKEN_ID": "YOUR_TOKEN_ID",
        "NS_TOKEN_SECRET": "YOUR_TOKEN_SECRET"
      }
    }
  }
}
```

### Cursor

Add to `.cursor/mcp.json` in your project:

```json
{
  "mcpServers": {
    "ns-mcp-china": {
      "command": "npx",
      "args": ["ns-mcp-china"],
      "env": {
        "NS_ACCOUNT_ID": "YOUR_ACCOUNT_ID",
        "NS_CONSUMER_KEY": "YOUR_CONSUMER_KEY",
        "NS_CONSUMER_SECRET": "YOUR_CONSUMER_SECRET",
        "NS_TOKEN_ID": "YOUR_TOKEN_ID",
        "NS_TOKEN_SECRET": "YOUR_TOKEN_SECRET"
      }
    }
  }
}
```

### Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `NS_ACCOUNT_ID` | Yes | NetSuite account ID (e.g. `1234567_SB1`) |
| `NS_CONSUMER_KEY` | Yes | OAuth consumer key from integration |
| `NS_CONSUMER_SECRET` | Yes | OAuth consumer secret from integration |
| `NS_TOKEN_ID` | Yes | Access token ID |
| `NS_TOKEN_SECRET` | Yes | Access token secret |
| `NS_BASE_URL` | No | Override SuiteTalk base URL |

## Available Tools (17)

### Record Operations

| Tool | Description |
|------|-------------|
| `ns_createRecord` | Create a new record (customer, salesOrder, invoice, etc.) |
| `ns_getRecord` | Retrieve a record by internal ID, with optional field selection |
| `ns_updateRecord` | Update fields on an existing record (PATCH semantics) |

### SuiteQL

| Tool | Description |
|------|-------------|
| `ns_runCustomSuiteQL` | Execute a custom SuiteQL query with pagination |
| `ns_getSuiteQLMetadata` | Discover available tables and column definitions |

### Saved Searches

| Tool | Description |
|------|-------------|
| `ns_listSavedSearches` | List saved searches, optionally filtered by record type |
| `ns_runSavedSearch` | Execute a saved search by ID |

### Reports

| Tool | Description |
|------|-------------|
| `ns_listAllReports` | List all available financial and operational reports |
| `ns_runReport` | Run a report (trial balance, P&L, AR/AP aging, etc.) with filters |
| `ns_report_filters_app` | Get available filter options for reports |

### Metadata

| Tool | Description |
|------|-------------|
| `ns_getRecordTypeMetadata` | Get field definitions and sublists for a record type |
| `ns_getSubsidiaries` | List all subsidiaries with currencies and hierarchy |
| `ns_getAccountingBooks` | List accounting books (primary and secondary) |
| `ns_getAccountingContexts` | List accounting contexts for multi-currency |
| `ns_getNexusIds` | List tax nexus records by country |

### Interactive Helpers

| Tool | Description |
|------|-------------|
| `ns_prompt_library_app` | Browse pre-built prompt templates for common operations |
| `ns_selector_app` | Discover valid record types and their key fields |

## Usage Examples

Ask your AI assistant in natural language:

- "List all customers created this month"
- "Create a new customer named Acme Corp with email info@acme.com"
- "Run the trial balance report for January 2026"
- "Show me the AR aging report and highlight overdue invoices"
- "What SuiteQL tables are available for querying transactions?"
- "Update customer 1234's email to new@email.com"
- "Run saved search 55 and show the results"

## Development

```bash
# Install dependencies
npm install

# Build TypeScript
npm run build

# Watch mode
npm run dev

# Run locally
npm start

# Publish to npm
npm publish --access public
```

## Project Structure

```
ns-mcp-china/
├── src/
│   ├── index.ts              # MCP server entry point
│   ├── netsuite-client.ts    # NetSuite REST API client with OAuth 1.0a
│   └── tools/
│       ├── records.ts        # ns_createRecord, ns_getRecord, ns_updateRecord
│       ├── suiteql.ts        # ns_runCustomSuiteQL, ns_getSuiteQLMetadata
│       ├── searches.ts       # ns_listSavedSearches, ns_runSavedSearch
│       ├── reports.ts        # ns_listAllReports, ns_runReport, ns_report_filters_app
│       ├── metadata.ts       # ns_getRecordTypeMetadata, ns_getSubsidiaries, ns_getAccountingBooks, ns_getAccountingContexts, ns_getNexusIds
│       └── apps.ts           # ns_prompt_library_app, ns_selector_app
├── server.json               # MCP Registry description
├── package.json
├── tsconfig.json
├── .env.example
├── LICENSE
└── README.md
```

## Security

- All credentials are passed via environment variables, never hardcoded
- OAuth 1.0a HMAC-SHA256 signing per request
- No credentials are logged or transmitted outside of NetSuite API calls
- Users should set appropriate NetSuite role permissions (least privilege)

## License

MIT
