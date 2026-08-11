#!/usr/bin/env node
/**
 * NS MCP Setup — OAuth 2.0 Authorization Code Flow with PKCE
 *
 * Connects WorkBuddy to NetSuite MCP using the same flow as Dify:
 *   1. Generate code_verifier + code_challenge (PKCE)
 *   2. Start local HTTP server on random port to capture callback
 *   3. Open browser to NetSuite's authorization endpoint
 *   4. User clicks "Approve" in NetSuite UI
 *   5. Browser redirects back to local server with auth code
 *   6. Exchange code + code_verifier for access_token
 *   7. Save access_token (and refresh_token if provided) to ~/.workbuddy/mcp.json
 */

import readline from 'readline';
import http from 'http';
import crypto from 'crypto';
import { exec } from 'child_process';
import fs from 'fs';
import path from 'path';
import os from 'os';

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => new Promise((resolve) => rl.question(q, (a) => resolve(a.trim())));
const mask = (s) => (s.length <= 8 ? '****' : s.substring(0, 4) + '****' + s.substring(s.length - 4));

const SUCCESS_HTML = (title, body, isError = false) => `
<!DOCTYPE html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>NS MCP Setup</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
         max-width: 600px; margin: 60px auto; padding: 20px; background: #fafafa; color: #111; }
  .card { background: white; border-radius: 12px; padding: 32px; box-shadow: 0 2px 12px rgba(0,0,0,0.08); }
  h1 { color: ${isError ? '#dc2626' : '#16a34a'}; margin-top: 0; }
  code { background: #f3f4f6; padding: 2px 6px; border-radius: 4px; font-size: 13px; }
</style>
</head><body>
<div class="card">
  <h1>${isError ? '✗' : '✓'} ${title}</h1>
  <p>${body}</p>
  <p style="color:#666;font-size:13px">这个窗口可以关闭了。回到终端继续。</p>
</div>
</body></html>`;

// PKCE helpers (RFC 7636)
const generateCodeVerifier = () => crypto.randomBytes(32).toString('base64url');
const deriveCodeChallenge = (verifier) =>
  crypto.createHash('sha256').update(verifier).digest('base64url');
const generateState = () => crypto.randomBytes(16).toString('hex');

function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = http.createServer();
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
}

// 固定端口 (跟用户已设置的 redirect URI 一致，避免 mismatch)
// 如果用户之前已设过 38271，可以同步改成 38271，redirect URI 不用来回改
const FIXED_REDIRECT_PORT = 38271;

function waitForCallback(port, expectedState, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    let timeoutHandle;
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url, `http://127.0.0.1:${port}`);
      if (reqUrl.pathname !== '/callback') {
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(SUCCESS_HTML('Not Found', '无效路径', true));
        return;
      }
      const code = reqUrl.searchParams.get('code');
      const error = reqUrl.searchParams.get('error');
      const state = reqUrl.searchParams.get('state');

      if (state !== expectedState) {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(SUCCESS_HTML('State 不匹配', '可能存在 CSRF 攻击，请重新运行 setup。', true));
        clearTimeout(timeoutHandle);
        server.close();
        reject(new Error('OAuth state mismatch — possible CSRF'));
        return;
      }

      if (error) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(SUCCESS_HTML('授权失败', `NetSuite 返回错误: <code>${error}</code>`, true));
        clearTimeout(timeoutHandle);
        server.close();
        reject(new Error(`Authorization denied: ${error}`));
        return;
      }

      if (code) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(SUCCESS_HTML('授权成功', '正在写入 mcp.json...'));
        clearTimeout(timeoutHandle);
        server.close();
        resolve(code);
        return;
      }

      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(SUCCESS_HTML('未知错误', '没收到 code 或 error 参数', true));
    });

    server.listen(port, '127.0.0.1', () => {
      console.log(`  回调服务器已启动: http://127.0.0.1:${port}/callback`);
    });

    timeoutHandle = setTimeout(() => {
      server.close();
      reject(new Error('授权超时（120 秒）。请重试。'));
    }, timeoutMs);

    server.on('error', (err) => {
      clearTimeout(timeoutHandle);
      reject(err);
    });
  });
}

async function exchangeCodeForToken({ accountId, clientId, clientSecret, code, codeVerifier, redirectUri }) {
  // NetSuite OAuth 2.0 token endpoint (per Oracle docs)
  // https://<accountId>.suitetalk.api.netsuite.com/services/rest/auth/oauth2/v1/token
  const tokenUrl = `https://${accountId}.suitetalk.api.netsuite.com/services/rest/auth/oauth2/v1/token`;

  // Per NetSuite docs: client credentials MUST go in HTTP Basic Auth header, not form body
  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
  }).toString();

  const response = await fetch(tokenUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept': 'application/json',
      'Authorization': `Basic ${basicAuth}`,
      'Cache-Control': 'no-cache',
    },
    body,
  });

  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  if (!response.ok) {
    throw new Error(`Token 交换失败 (HTTP ${response.status}): ${JSON.stringify(data)}`);
  }
  return data;
}

function openBrowser(url) {
  const cmd = process.platform === 'darwin' ? `open "${url}"` :
              process.platform === 'win32' ? `start "${url}"` :
              `xdg-open "${url}"`;
  exec(cmd, (err) => {
    if (err) {
      console.log(`  ⚠️  无法自动打开浏览器。请手动复制 URL:`);
      console.log(`     ${url}`);
    }
  });
}

function readExistingConfig(p) {
  if (!fs.existsSync(p)) return { mcpServers: {} };
  try {
    const obj = JSON.parse(fs.readFileSync(p, 'utf-8'));
    if (!obj.mcpServers) obj.mcpServers = {};
    return obj;
  } catch {
    return { mcpServers: {} };
  }
}

function writeConfig(p, cfg) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(cfg, null, 2) + '\n');
}

async function main() {
  const args = process.argv.slice(2);
  const tokenOnly = args.includes('--token-only') || args.includes('-t');

  console.log(`
  ╔════════════════════════════════════════════════════════╗
  ║   NS MCP Setup (OAuth 2.0 Authorization Code + PKCE)  ║
  ║   NetSuite MCP 配置向导 — 与 Dify 使用相同流程        ║
  ╚════════════════════════════════════════════════════════╝
  ${tokenOnly ? '\n  (模式: --token-only，只输出 access_token，不动 mcp.json)\n' : ''}
  `);

  console.log('  前置条件（请先在 NetSuite 后台完成，下面 5 步都不能漏）：');
  console.log('');
  console.log('  ⛳ 步骤 A：Enable Features');
  console.log('    Setup > Company > Enable Features > SuiteCloud 标签');
  console.log('    ✅ Server SuiteScript');
  console.log('    ✅ REST Web Services');
  console.log('    ✅ OAuth 2.0');
  console.log('    ✅ Token-Based Authentication（如果还要做 TBA 用）');
  console.log('');
  console.log('  ⛳ 步骤 B：安装 MCP Standard Tools SuiteApp');
  console.log('    Customization > SuiteBundler > Search & Install Bundles');
  console.log('    搜 "MCP Standard Tools" → Install');
  console.log('    ⚠️  没装这个，/services/mcp/v1/all 不会有工具返回');
  console.log('');
  console.log('  ⛳ 步骤 C：建一个专用 role（不能用 Administrator）');
  console.log('    Setup > Users/Roles > Manage Roles > New');
  console.log('    Permissions:');
  console.log('      Setup → MCP Server Connection (Full)');
  console.log('      Setup → Log in using OAuth 2.0 Access Tokens (Full)');
  console.log('      Setup → REST Web Services (Full)');
  console.log('    保存后把这个 role 分配给你登录用的用户（Lists > Employees）');
  console.log('');
  console.log('  ⛳ 步骤 D：建 OAuth 2.0 Integration');
  console.log('    Setup > Integration > Manage Integrations > New');
  console.log('    Authentication 标签下：');
  console.log('      ✅ 授权代码授予  (Authorization Code Grant)');
  console.log('      ✅ Public Client      ← 关键！MCP service 必须勾');
  console.log('      ❌ 客户端凭据授予（M2M）  ← 不要勾');
  console.log('      ✅ NETSUITE AI CONNECTOR SERVICE（范围，只勾这一个）');
  console.log('      ✅ 用户凭据（可勾）');
  console.log('      Redirect URI: 先空，脚本下一步会打印');
  console.log('    保存后立刻记下 Client ID（Consumer Key）');
  console.log('');
  console.log('  ⛳ 步骤 E：用 non-Administrator 用户登录 NetSuite，做授权');
  console.log('    用 C 步骤里那个 role 登录，不能用 admin');
  console.log('');

  const accountId = await ask('  NetSuite Account ID (例如 td3059619): ');
  const clientId = await ask('  OAuth 2.0 Client ID: ');
  const clientSecret = await ask('  OAuth 2.0 Client Secret: ');
  rl.close();

  if (!accountId || !clientId || !clientSecret) {
    console.error('\n  ✗ 所有字段都必填');
    process.exit(1);
  }

  console.log('\n  ─────────────────────────────────────────────');
  console.log(`  Account:       ${accountId}`);
  console.log(`  Client ID:     ${mask(clientId)}`);
  console.log(`  Client Secret: ${mask(clientSecret)}`);
  console.log('  ─────────────────────────────────────────────');

  // 1. 启动回调服务器 — 使用固定端口 38271（用户 NetSuite 已配置此 redirect URI）
  const port = FIXED_REDIRECT_PORT;
  // 如果 38271 被占用，提示用户修改端口
  try {
    const test = http.createServer();
    await new Promise((r, rj) => {
      test.once('error', rj);
      test.listen(port, '127.0.0.1', () => { test.close(r); });
    });
  } catch (err) {
    if (err.code === 'EADDRINUSE') {
      console.error(`\n  ✗ 端口 ${port} 被占用。`);
      console.error(`  请用 lsof -i :${port} 找出占用进程，杀掉后再跑。`);
      console.error(`  或者改 FIXED_REDIRECT_PORT 为其他可用端口（同步修改 NetSuite redirect URI）。`);
      process.exit(1);
    }
    throw err;
  }
  const redirectUri = `http://127.0.0.1:${port}/callback`;
  const codeVerifier = generateCodeVerifier();
  const codeChallenge = deriveCodeChallenge(codeVerifier);
  const state = generateState();

  console.log(`\n  [1/4] 启动本地回调服务器: ${redirectUri}`);

  // 2. 提示用户添加 Redirect URI
  const rl2 = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask2 = (q) => new Promise((resolve) => rl2.question(q, (a) => resolve(a.trim())));

  console.log(`\n  ⚠️  现在请你把以下 Redirect URI 添加到 NetSuite 后台：`);
  console.log(`     ${redirectUri}`);
  console.log(`     路径：Setup > Integration > [你的 Integration] > OAuth 2.0 > Redirect URI`);
  console.log(`\n  （如果 Integration 已启用，你也可以稍后随时加。我们已经启动服务器等你了。）`);

  const proceed = await ask2('  已添加？(直接回车继续，或按 Ctrl+C 取消): ');
  rl2.close();

  // 3. 打开浏览器到授权页
  // NetSuite OAuth 2.0 authorize endpoint 必须在 .app.netsuite.com 域下
  // 路径: /app/login/oauth2/authorize.nl
  const authUrl = new URL(`https://${accountId}.app.netsuite.com/app/login/oauth2/authorize.nl`);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  // NetSuite AI Connector Service 在 OAuth 请求里表示为 scope=mcp
  authUrl.searchParams.set('scope', 'mcp');
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('state', state);

  console.log('\n  [2/4] 打开浏览器到 NetSuite 授权页...');
  console.log(`        ${authUrl.toString()}`);
  openBrowser(authUrl.toString());

  // 4. 等待回调
  console.log('\n  [3/4] 等待浏览器授权（120 秒超时）...');
  console.log('        请在打开的浏览器里点击 "Authorize" 或 "Approve"');

  let code;
  try {
    code = await waitForCallback(port, state, 120000);
  } catch (err) {
    console.error(`\n  ✗ ${err.message}`);
    process.exit(1);
  }
  console.log(`        ✓ 收到授权码`);

  // 5. 用 code 换 token
  console.log('\n  [4/4] 用授权码交换 access_token...');
  let tokenData;
  try {
    tokenData = await exchangeCodeForToken({
      accountId,
      clientId,
      clientSecret,
      code,
      codeVerifier,
      redirectUri,
    });
  } catch (err) {
    console.error(`\n  ✗ ${err.message}`);
    process.exit(1);
  }

  const accessToken = tokenData.access_token;
  const expiresIn = tokenData.expires_in || 3600;
  const refreshToken = tokenData.refresh_token;

  console.log(`        ✓ access_token (${mask(accessToken)})`);
  console.log(`        ✓ 过期时间: ${Math.round(expiresIn / 60)} 分钟`);
  if (refreshToken) console.log(`        ✓ refresh_token 已拿到（方案 B 自动续期用）`);

  // 6. 写 mcp.json 或只输出 token
  const mcpPath = path.join(os.homedir(), '.workbuddy', 'mcp.json');
  const endpoint = `https://${accountId}.suitetalk.api.netsuite.com/services/mcp/v1/all`;
  const headerValue = `Authorization: Bearer ${accessToken}`;

  if (tokenOnly) {
    // 方案 A 专用：只输出 token，让用户手动粘贴到 mcp.json
    console.log(`\n  ╔════════════════════════════════════════════════════════╗`);
    console.log(`  ║   ✓ 拿到 access_token                                  ║`);
    console.log(`  ╚════════════════════════════════════════════════════════╝`);
    console.log('\n  把下面这块 JSON 复制进 ~/.workbuddy/mcp.json：\n');
    console.log(JSON.stringify({
      mcpServers: {
        'ns-mcp-china': {
          command: 'npx',
          args: ['-y', 'mcp-remote', endpoint, '--header', headerValue],
          env: {
            NS_ACCOUNT_ID: accountId,
            NS_CLIENT_ID: clientId,
            NS_CLIENT_SECRET: clientSecret,
          },
          description: `NetSuite MCP (Account: ${accountId})`,
          disabled: false,
        },
      },
    }, null, 2));
    console.log(`\n  ⚠️  提醒：access_token ${Math.round(expiresIn / 60)} 分钟后过期，过期后重跑此工具重新授权。`);
    return;
  }

  config.mcpServers['ns-mcp-china'] = {
    command: 'npx',
    args: ['-y', 'mcp-remote', endpoint, '--header', headerValue],
    env: {
      NS_ACCOUNT_ID: accountId,
      NS_CLIENT_ID: clientId,
      NS_CLIENT_SECRET: clientSecret,
      NS_ACCESS_TOKEN: accessToken,
      ...(refreshToken && { NS_REFRESH_TOKEN: refreshToken }),
      NS_TOKEN_EXPIRES_AT: String(Date.now() + expiresIn * 1000),
    },
    description: `NetSuite MCP (Account: ${accountId})`,
    disabled: false,
  };

  writeConfig(mcpPath, config);
  console.log(`\n        ✓ mcp.json 已更新: ${mcpPath}`);

  console.log(`\n  ╔════════════════════════════════════════════════════════╗`);
  console.log(`  ║   ✓ 配置完成！                                        ║`);
  console.log(`  ╚════════════════════════════════════════════════════════╝`);
  console.log('\n  下一步：');
  console.log('    1. 完全退出 WorkBuddy 然后重新打开');
  console.log('    2. 进入 连接器 > 自定义连接器 > 找到 "ns-mcp-china" > 点 Trust');
  console.log('    3. 告诉 AI "查询 NetSuite 的所有 subsidiary" 测试连接');
  console.log('\n  Token 管理：');
  console.log(`    - access_token ${Math.round(expiresIn / 60)} 分钟后过期`);
  console.log('    - 过期后重跑此工具重新授权');
  if (refreshToken) console.log('    - 或者用 refresh_token 自动换新（v2 功能）');
}

main().catch((err) => {
  console.error(`\n  ✗ 意外错误: ${err.message}`);
  try { rl.close(); } catch {}
  process.exit(1);
});
