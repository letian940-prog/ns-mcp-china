# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.3.1] - 2026-09-10

### Changed
- Product wording neutralized from "Kimi" to generic "AI 助理 / AI assistant" across the setup wizard, legacy CLI, and README (Kimi Work-specific integration docs unchanged)
- npm package name: `netsuite-mcp-kimi` → `netsuite-mcp`
- server.json title: "NetSuite MCP (Kimi)" → "NetSuite MCP"

## [2.3.0] - 2026-09-10

### Changed
- **Rebrand**: WorkBuddy branding replaced with Kimi / generic "AI assistant" wording across the connector, setup wizard UI, and README
- Setup success page now shows Kimi-specific next steps (install plugin from the personal tab, start a new session)
- mcpServers config key: `netsuite-mcp-workbuddy` → `netsuite-mcp`
- npm package name: `netsuite-mcp-workbuddy` → `netsuite-mcp-kimi`
- server.json: id `io.github.bolton-z/netsuite-mcp`, repository now points to `Bolton-Z/ns-mcp-china`

## [2.2.0] - 2026-08-31

### Added
- **Kimi Work support**: new `--kimi` command installs the connector into Kimi Work's MCP config in one shot
- Auto-detects Kimi Work runtime dir (macOS/Windows), honors `KIMI_WORK_HOME` env var
- Tokens shared across WorkBuddy and Kimi Work (`~/.ns-mcp/tokens.json`) — refresh from either client works for both
- README: bilingual "Kimi Work" sections and updated mode table

## [2.1.0] - 2026-08-12

### Changed
- **Project renamed** from "NS MCP China" to **"NetSuite MCP for WorkBuddy"**
- npm package name: `ns-mcp-china` → `netsuite-mcp-workbuddy`
- mcpServers config key: `ns-mcp-china` → `netsuite-mcp-workbuddy`
- server.json title updated to "NetSuite MCP for WorkBuddy"

### Added
- **Bilingual README** (Chinese + English) with beginner-friendly step-by-step guide
- Clear 4-step installation flow: NetSuite config → Clone → Setup wizard → Verify
- Simplified language throughout — designed for non-technical users

## [2.0.0] - 2026-08-11

### Changed
- **Breaking**: Switched from OAuth 1.0a TBA to **OAuth 2.0 Authorization Code + PKCE** flow
- Replaced standalone setup wizard with unified `ns-mcp-connector.js` (zero external dependencies)
- Token now stored in `~/.ns-mcp/tokens.json` (permission 600) instead of mcp.json
- mcp.json no longer contains sensitive credentials — only points to the connector script

### Added
- **Web-based setup UI** (`--setup` mode): Dify-like 3-field form, one-click OAuth
- **Automatic token refresh**: connector uses refresh_token to renew expired access tokens
- **Auto re-authentication**: if refresh_token also expires, connector opens browser for re-auth
- **MCP proxy mode**: forwards JSON-RPC between MCP client and NetSuite's official MCP endpoint
- **SSE response parsing**: handles Server-Sent Events responses from NetSuite
- **Session ID management**: tracks Mcp-Session-Id across requests

### Removed
- OAuth 1.0a HMAC-SHA256 signing (legacy, still available in `src/` for reference)
- `diagnose.cjs`, `diagnose-oauth2.cjs` diagnostic scripts
- `quickstart.sh` (replaced by `--setup` mode)

## [1.0.0] - 2026-08-11

### Added
- Initial release with OAuth 1.0a TBA authentication
- 17 MCP tools covering NetSuite ERP operations
- MCP Registry description file (`server.json`)
- Multi-platform configuration guides (WorkBuddy, Claude Desktop, Cursor)
