#!/bin/bash
# NS MCP Tools China - Quick Start Script
# Run this script to set up the project from source

set -e

echo "=== NS MCP Tools China - Setup ==="
echo ""

# Check Node.js
if ! command -v node &> /dev/null; then
    echo "Error: Node.js is not installed. Please install Node.js >= 18.0.0"
    exit 1
fi

NODE_VERSION=$(node -v | sed 's/v//' | cut -d. -f1)
if [ "$NODE_VERSION" -lt 18 ]; then
    echo "Error: Node.js version >= 18 required. Current: $(node -v)"
    exit 1
fi
echo "Node.js: $(node -v)"

# Install dependencies
echo ""
echo "Installing dependencies..."
npm install --no-audit --no-fund

# Build TypeScript
echo ""
echo "Building TypeScript..."
npm run build

# Verify build
if [ -f dist/index.js ]; then
    echo ""
    echo "Build successful!"
    echo "  Output: dist/index.js"
else
    echo "Error: Build failed - dist/index.js not found"
    exit 1
fi

# Initialize git if not already
if [ ! -d .git ]; then
    echo ""
    echo "Initializing git repository..."
    git init
    git add -A
    git commit -m "Initial release: NS MCP Tools China v1.0.0

17 MCP tools for NetSuite ERP:
- Record CRUD (create, get, update)
- SuiteQL queries and metadata
- Saved searches (list, run)
- Financial reports (trial balance, P&L, AR/AP aging, etc.)
- Metadata (record types, subsidiaries, accounting books, nexus)
- Interactive helpers (prompt library, record selector)

OAuth 1.0a HMAC-SHA256 authentication via environment variables."
fi

echo ""
echo "=== Setup Complete ==="
echo ""
echo "Next steps:"
echo "  1. Copy .env.example to .env and fill in your NetSuite credentials"
echo "  2. Test locally: node dist/index.js"
echo "  3. Create a GitHub repo and push:"
echo "     gh repo create ns-mcp-china --public --source=. --push"
echo "  4. Publish to npm:"
echo "     npm publish --access public"
echo ""
echo "Or use npx for instant usage:"
echo "  npx ns-mcp-china"
