# Contributing

Contributions are welcome! Here's how you can help.

## Development Setup

```bash
git clone https://github.com/letian940-prog/ns-mcp-china.git
cd ns-mcp-china
npm install
npm run build
```

## Project Structure

```
ns-mcp-china/
├── bin/
│   └── ns-mcp-connector.js   # Main connector (zero deps, ~800 lines)
│                              #   --setup: Web-based OAuth setup wizard
│                              #   default: MCP proxy with auto token refresh
├── src/                       # Legacy stdio MCP server (TypeScript)
│   ├── index.ts               # MCP server entry point
│   ├── netsuite-client.ts     # NetSuite REST API client
│   └── tools/                 # 17 tool definitions
├── server.json                # MCP Registry description
├── package.json
├── tsconfig.json
└── README.md
```

## Architecture

The connector (`bin/ns-mcp-connector.js`) runs in two modes:

1. **Setup mode** (`--setup`): Starts a local HTTP server on port 38271, serves a web form, handles OAuth 2.0 Authorization Code + PKCE flow, saves tokens to `~/.ns-mcp/tokens.json`, and updates `~/.workbuddy/mcp.json`.

2. **Proxy mode** (default): Reads JSON-RPC messages from stdin, forwards them to NetSuite's MCP endpoint (`/services/mcp/v1/all`) with a Bearer token, and writes responses to stdout. Automatically refreshes expired tokens using refresh_token.

## Key Design Decisions

- **Zero external dependencies**: The connector only uses Node.js built-in modules (`http`, `crypto`, `fs`, `path`, `os`, `child_process`, `readline`). This ensures it works immediately after `git clone` without `npm install`.
- **Token storage**: Tokens are stored in `~/.ns-mcp/tokens.json` with file permission 600, separate from mcp.json.
- **Fixed port 38271**: The OAuth callback server uses a fixed port so the Redirect URI doesn't change between runs.

## Adding a New Tool

The `src/tools/` directory contains the legacy stdio server tool definitions. To add tools to the connector's proxy mode, no changes are needed — the connector forwards all MCP messages transparently to NetSuite's official MCP endpoint, which determines available tools.

## Pull Request Process

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/my-improvement`)
3. Commit your changes (`git commit -m 'Add my improvement'`)
4. Push to the branch (`git push origin feature/my-improvement`)
5. Open a Pull Request

## Reporting Issues

Use GitHub Issues. Include:
- NetSuite account type (production/sandbox/trial)
- Node.js version
- Error message and terminal output
- Steps to reproduce
