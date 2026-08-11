# Contributing

Contributions are welcome! Here's how you can help.

## Development Setup

```bash
git clone https://github.com/yourname/ns-mcp-china.git
cd ns-mcp-china
npm install
npm run build
```

## Project Structure

- `src/index.ts` — MCP server entry point, registers all tools
- `src/netsuite-client.ts` — NetSuite REST API client with OAuth 1.0a signing
- `src/tools/` — Tool definitions grouped by category

## Adding a New Tool

1. Choose or create a tool file in `src/tools/`
2. Define the tool using `server.tool(name, description, zodSchema, handler)`
3. Register the tool group in `src/index.ts`
4. Update `README.md` tool table
5. Update `server.json` description if needed

## Code Style

- TypeScript strict mode
- ESM modules (`"type": "module"`)
- Use `zod` for all input validation schemas
- Error handling: catch errors in tool handlers, return `{ isError: true }` with message

## Pull Request Process

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/my-new-tool`)
3. Commit your changes (`git commit -m 'Add my-new-tool'`)
4. Push to the branch (`git push origin feature/my-new-tool`)
5. Open a Pull Request

## Reporting Issues

Use GitHub Issues. Include:
- NetSuite account type (production/sandbox)
- Node.js version
- Error message and stack trace
- Steps to reproduce
