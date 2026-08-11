# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-08-11

### Added
- Initial release of NS MCP Tools China
- 17 MCP tools covering NetSuite ERP operations:
  - Record CRUD: `ns_createRecord`, `ns_getRecord`, `ns_updateRecord`
  - SuiteQL: `ns_runCustomSuiteQL`, `ns_getSuiteQLMetadata`
  - Saved Searches: `ns_listSavedSearches`, `ns_runSavedSearch`
  - Reports: `ns_listAllReports`, `ns_runReport`, `ns_report_filters_app`
  - Metadata: `ns_getRecordTypeMetadata`, `ns_getSubsidiaries`, `ns_getAccountingBooks`, `ns_getAccountingContexts`, `ns_getNexusIds`
  - Helpers: `ns_prompt_library_app`, `ns_selector_app`
- OAuth 1.0a HMAC-SHA256 Token-Based Authentication
- MCP Registry description file (`server.json`)
- Multi-platform configuration guides (WorkBuddy, Claude Desktop, Cursor)
