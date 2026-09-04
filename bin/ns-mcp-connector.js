#!/usr/bin/env node
/**
 * NetSuite MCP Connector
 *
 * Three modes:
 *   --setup   Web-based setup tool (Dify-like experience)
 *   --kimi    Install connector into Kimi Work's mcp.json
 *   default   MCP proxy with automatic token refresh
 *
 * Usage:
 *   node ns-mcp-connector.js --setup     # Run web setup UI (first-time OAuth)
 *   node ns-mcp-connector.js --kimi      # Install into Kimi Work
 *   node ns-mcp-connector.js             # Run as MCP proxy (used by mcp.json)
 *
 * Architecture (proxy mode):
 *   Client (stdio) ←→ Connector ←→ NetSuite MCP endpoint (HTTP)
 *                       ↕
 *                 Token management
 *                 (OAuth + auto-refresh)
 */

import http from 'http';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { exec } from 'child_process';
import { fileURLToPath } from 'url';
import readline from 'readline';

// ============================================================
// Constants
// ============================================================

const PORT = 38271;
const HOST = '127.0.0.1';
const TOKEN_DIR = path.join(os.homedir(), '.ns-mcp');
const TOKEN_FILE = path.join(TOKEN_DIR, 'tokens.json');
const MCP_CONFIG_FILE = path.join(os.homedir(), '.workbuddy', 'mcp.json');

const SCRIPT_PATH = fileURLToPath(import.meta.url);

// NetSuite OAuth 2.0 endpoints
const NS_AUTHORIZE_PATH = '/app/login/oauth2/authorize.nl';
const NS_TOKEN_PATH = '/services/rest/auth/oauth2/v1/token';
const NS_MCP_PATH = '/services/mcp/v1/all';
const NS_SCOPE = 'mcp';

// ============================================================
// Utility Functions
// ============================================================

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const mask = (s) => (s.length <= 8 ? '****' : s.substring(0, 4) + '****' + s.substring(s.length - 4));

// PKCE (RFC 7636)
const genVerifier = () => crypto.randomBytes(32).toString('base64url');
const genChallenge = (v) => crypto.createHash('sha256').update(v).digest('base64url');
const genState = () => crypto.randomBytes(16).toString('hex');

function extractAccountId(input) {
  const m = input.match(/https:\/\/([^.]+)\.suitetalk\.api\.netsuite\.com/);
  if (m) return m[1];
  if (/^[a-zA-Z0-9_-]+$/.test(input.trim())) return input.trim();
  return null;
}

function buildAuthorizeUrl(accountId) {
  return `https://${accountId}.app.netsuite.com${NS_AUTHORIZE_PATH}`;
}

function buildTokenUrl(accountId) {
  return `https://${accountId}.suitetalk.api.netsuite.com${NS_TOKEN_PATH}`;
}

function buildMcpEndpoint(accountId) {
  return `https://${accountId}.suitetalk.api.netsuite.com${NS_MCP_PATH}`;
}

function openBrowser(url) {
  const cmd = process.platform === 'darwin' ? `open "${url}"` :
              process.platform === 'win32' ? `start "${url}"` :
              `xdg-open "${url}"`;
  exec(cmd, () => {});
}

// ============================================================
// Token Management
// ============================================================

function loadToken() {
  try {
    if (!fs.existsSync(TOKEN_FILE)) return null;
    return JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf-8'));
  } catch {
    return null;
  }
}

function saveToken(data) {
  fs.mkdirSync(TOKEN_DIR, { recursive: true });
  fs.writeFileSync(TOKEN_FILE, JSON.stringify(data, null, 2) + '\n');
  try { fs.chmodSync(TOKEN_FILE, 0o600); } catch {}
}

function isTokenValid(token) {
  if (!token?.expires_at) return false;
  return Date.now() < (token.expires_at - 5 * 60 * 1000);
}

async function refreshToken(token) {
  if (!token?.refresh_token) throw new Error('No refresh_token available');

  const tokenUrl = buildTokenUrl(token.account_id);
  const basic = Buffer.from(`${token.client_id}:${token.client_secret}`).toString('base64');

  const resp = await fetch(tokenUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept': 'application/json',
      'Authorization': `Basic ${basic}`,
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: token.refresh_token,
    }).toString(),
  });

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Refresh failed (HTTP ${resp.status}): ${text}`);
  }

  const data = await resp.json();
  const updated = {
    ...token,
    access_token: data.access_token,
    refresh_token: data.refresh_token || token.refresh_token,
    expires_at: Date.now() + (data.expires_in || 3600) * 1000,
  };
  saveToken(updated);
  return updated;
}

// ============================================================
// OAuth Code Exchange
// ============================================================

async function exchangeCodeForToken({ accountId, clientId, clientSecret, code, verifier, redirectUri }) {
  const tokenUrl = buildTokenUrl(accountId);
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

  const resp = await fetch(tokenUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept': 'application/json',
      'Authorization': `Basic ${basic}`,
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    }).toString(),
  });

  const text = await resp.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { raw: text }; }

  if (!resp.ok) {
    const err = new Error(`Token exchange failed (HTTP ${resp.status})`);
    err.detail = data;
    throw err;
  }

  return {
    account_id: accountId,
    client_id: clientId,
    client_secret: clientSecret,
    endpoint: buildMcpEndpoint(accountId),
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: Date.now() + (data.expires_in || 3600) * 1000,
  };
}

// ============================================================
// MCP Proxy — Forward JSON-RPC between WorkBuddy and NetSuite
// ============================================================

function parseSSE(text) {
  const msgs = [];
  for (const block of text.split('\n\n')) {
    let data = '';
    for (const line of block.split('\n')) {
      if (line.startsWith('data: ')) data += line.slice(6);
      else if (line.startsWith('data:')) data += line.slice(5);
    }
    if (data) {
      try { msgs.push(JSON.parse(data)); } catch {}
    }
  }
  return msgs;
}

async function forwardToNetSuite(message, accessToken, endpoint, sessionId) {
  const headers = {
    'Content-Type': 'application/json',
    'Accept': 'application/json, text/event-stream',
    'Authorization': `Bearer ${accessToken}`,
  };
  if (sessionId) headers['Mcp-Session-Id'] = sessionId;

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(message),
  });

  const newSid = resp.headers.get('Mcp-Session-Id') || sessionId;

  if (resp.status === 401) {
    const err = new Error('Unauthorized');
    err.status = 401;
    throw err;
  }

  if (resp.status === 202) {
    return { messages: [], sessionId: newSid };
  }

  const ct = resp.headers.get('Content-Type') || '';
  const text = await resp.text();

  if (ct.includes('text/event-stream')) {
    return { messages: parseSSE(text), sessionId: newSid };
  }

  // Single JSON response
  try {
    const data = JSON.parse(text);
    return { messages: [data], sessionId: newSid };
  } catch {
    return {
      messages: [{
        jsonrpc: '2.0',
        error: { code: -32603, message: `Non-JSON response (${resp.status}): ${text.substring(0, 300)}` },
        id: message.id ?? null,
      }],
      sessionId: newSid,
    };
  }
}

async function ensureToken(token, envCreds) {
  // 1. Check if existing token is valid
  if (isTokenValid(token)) return token;

  // 2. Try refresh
  if (token?.refresh_token) {
    try {
      process.stderr.write('[ns-mcp] Refreshing token...\n');
      return await refreshToken(token);
    } catch (err) {
      process.stderr.write('[ns-mcp] Refresh failed: ' + err.message + '\n');
    }
  }

  // 3. Silent OAuth in proxy mode is unreliable — the parent MCP client
  //    times out the child process before the user finishes browser auth.
  //    Only attempt it when running in a foreground TTY (manual --setup).
  //    In proxy mode, throw a clear, actionable error instead.
  if (!process.stdin.isTTY) {
    const err = new Error(
      'NetSuite token expired and refresh failed. ' +
      'Re-authorize by running in a terminal:\n' +
      '  node ' + SCRIPT_PATH + ' --setup\n' +
      'Then fully restart ' + (process.env.WORKBUDDY_PARENT ? 'WorkBuddy' : 'this MCP client') + '.'
    );
    err.code = 'NS_TOKEN_REAUTH_REQUIRED';
    throw err;
  }

  // 4. TTY mode: do OAuth interactively
  if (envCreds) {
    process.stderr.write('[ns-mcp] Starting OAuth flow...\n');
    return await doOAuthSilent(envCreds);
  }

  throw new Error('No valid token. Run: node ' + SCRIPT_PATH + ' --setup');
}

async function doOAuthSilent({ accountId, clientId, clientSecret }) {
  const verifier = genVerifier();
  const challenge = genChallenge(verifier);
  const state = genState();
  const redirectUri = `http://${HOST}:${PORT}/callback`;

  const authUrl = new URL(buildAuthorizeUrl(accountId));
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', NS_SCOPE);
  authUrl.searchParams.set('code_challenge', challenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('state', state);

  // Start callback server
  const code = await new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, `http://${HOST}:${PORT}`);
      if (url.pathname !== '/callback') {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const errParam = url.searchParams.get('error');
      const codeParam = url.searchParams.get('code');
      const stateParam = url.searchParams.get('state');

      if (errParam) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<h2>Authorization failed: ' + errParam + '</h2><p>Return to WorkBuddy.</p>');
        server.close();
        reject(new Error('OAuth error: ' + errParam));
        return;
      }
      if (stateParam !== state) {
        res.writeHead(400);
        res.end('State mismatch');
        server.close();
        reject(new Error('State mismatch'));
        return;
      }
      if (codeParam) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<h2>Authorization successful!</h2><p>You can close this tab and return to WorkBuddy.</p>');
        server.close();
        resolve(codeParam);
        return;
      }
      res.writeHead(400);
      res.end('Missing code');
    });

    server.listen(PORT, HOST, () => {
      process.stderr.write(`[ns-mcp] Opening browser for NetSuite authorization...\n`);
      openBrowser(authUrl.toString());
    });

    setTimeout(() => { server.close(); reject(new Error('OAuth timeout (120s)')); }, 120000);
    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        reject(new Error(`Port ${PORT} in use. Close other processes on this port.`));
      } else {
        reject(err);
      }
    });
  });

  const tokenData = await exchangeCodeForToken({
    accountId, clientId, clientSecret,
    code, verifier, redirectUri,
  });

  saveToken(tokenData);
  process.stderr.write('[ns-mcp] OAuth successful, token saved.\n');
  return tokenData;
}

async function runProxy() {
  // Read env credentials
  const envMcpUrl = process.env.NETSUITE_MCP_URL || process.env.NS_ENDPOINT;
  const envClientId = process.env.NETSUITE_CLIENT_ID || process.env.NS_CLIENT_ID;
  const envClientSecret = process.env.NETSUITE_CLIENT_SECRET || process.env.NS_CLIENT_SECRET;

  let envCreds = null;
  if (envClientId && envClientSecret) {
    const accountId = envMcpUrl ? extractAccountId(envMcpUrl) : null;
    if (accountId) {
      envCreds = { accountId, clientId: envClientId, clientSecret: envClientSecret };
    }
  }

  // Load existing token
  let token = loadToken();

  // Ensure we have a valid token
  try {
    token = await ensureToken(token, envCreds);
  } catch (err) {
    process.stderr.write('[ns-mcp] ' + err.message + '\n');
    process.exit(1);
  }

  const endpoint = token.endpoint || (envMcpUrl && extractAccountId(envMcpUrl) ? buildMcpEndpoint(envCreds.accountId) : envMcpUrl);
  let sessionId = null;

  process.stderr.write('[ns-mcp] Proxy started, forwarding to ' + (endpoint || 'NetSuite MCP') + '\n');

  // Read JSON-RPC from stdin
  const rl = readline.createInterface({ input: process.stdin, terminal: false });

  for await (const line of rl) {
    if (!line.trim()) continue;

    let message;
    try {
      message = JSON.parse(line);
    } catch {
      continue;
    }

    const isNotification = message.id === undefined || message.id === null;

    try {
      const result = await forwardToNetSuite(message, token.access_token, endpoint, sessionId);
      sessionId = result.sessionId;

      for (const msg of result.messages) {
        process.stdout.write(JSON.stringify(msg) + '\n');
      }
    } catch (err) {
      if (err.status === 401) {
        // Auto-refresh on 401
        try {
          process.stderr.write('[ns-mcp] Got 401, refreshing token...\n');
          token = await ensureToken(token, envCreds);

          const result = await forwardToNetSuite(message, token.access_token, endpoint, sessionId);
          sessionId = result.sessionId;

          for (const msg of result.messages) {
            process.stdout.write(JSON.stringify(msg) + '\n');
          }
        } catch (refreshErr) {
          if (!isNotification) {
            process.stdout.write(JSON.stringify({
              jsonrpc: '2.0',
              error: {
                code: -32001,
                message: 'Token expired and refresh failed. Run: node ' + SCRIPT_PATH + ' --setup',
              },
              id: message.id,
            }) + '\n');
          }
        }
      } else if (!isNotification) {
        process.stdout.write(JSON.stringify({
          jsonrpc: '2.0',
          error: { code: -32603, message: err.message || 'Unknown error' },
          id: message.id,
        }) + '\n');
      }
    }
  }
}

// ============================================================
// Web Setup (--setup mode)
// ============================================================

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function updateMcpConfig(connectorPath) {
  let config = { mcpServers: {} };
  try {
    if (fs.existsSync(MCP_CONFIG_FILE)) {
      config = JSON.parse(fs.readFileSync(MCP_CONFIG_FILE, 'utf-8'));
      if (!config.mcpServers) config.mcpServers = {};
    }
  } catch {}

  config.mcpServers['netsuite-mcp-workbuddy'] = {
    command: process.execPath,
    args: [connectorPath],
    env: {},
    description: 'NetSuite MCP for WorkBuddy (auto-managed token)',
    disabled: false,
  };

  fs.mkdirSync(path.dirname(MCP_CONFIG_FILE), { recursive: true });
  fs.writeFileSync(MCP_CONFIG_FILE, JSON.stringify(config, null, 2) + '\n');
}

// ============================================================
// Kimi Work Integration (--kimi mode)
// ============================================================

function getKimiWorkHome() {
  if (process.env.KIMI_WORK_HOME) return process.env.KIMI_WORK_HOME;
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'kimi-desktop', 'daimon-share', 'daimon', 'runtime', 'kimi-code', 'home');
  }
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'kimi-desktop', 'daimon-share', 'daimon', 'runtime', 'kimi-code', 'home');
  }
  return path.join(os.homedir(), '.local', 'share', 'kimi-desktop', 'daimon-share', 'daimon', 'runtime', 'kimi-code', 'home');
}

function installKimiWork() {
  console.log(`
  ╔══════════════════════════════════════════╗
  ║   NetSuite MCP → Kimi Work 安装向导      ║
  ╚══════════════════════════════════════════╝
  `);

  const token = loadToken();
  if (!token) {
    console.log('  ✗ 未找到已保存的 NetSuite 凭据 (~/.ns-mcp/tokens.json)');
    console.log('    请先完成 NetSuite 授权:');
    console.log('      node ns-mcp-connector.js --setup');
    console.log('    授权成功后，再运行本命令安装到 Kimi Work。\n');
    process.exit(1);
  }
  console.log(`  ✓ 找到已授权的 NetSuite 账号: ${token.account_id}`);

  const home = getKimiWorkHome();
  const configFile = path.join(home, 'mcp.json');
  console.log(`\n  Kimi Work 运行时目录: ${home}`);

  if (!fs.existsSync(home)) {
    console.log('  ⚠ 该目录尚不存在（Kimi Work 可能未安装或从未启动过）。');
    console.log('    将直接创建目录并写入配置。');
    console.log('    如果之后 Kimi Work 未识别到 MCP，请先启动一次 Kimi Work，再重跑本命令。\n');
  }

  // Preserve existing config from other MCP servers
  let config = { mcpServers: {} };
  try {
    if (fs.existsSync(configFile)) {
      config = JSON.parse(fs.readFileSync(configFile, 'utf-8'));
      if (!config.mcpServers) config.mcpServers = {};
    }
  } catch {
    console.log('  ⚠ 现有 mcp.json 无法解析，将重新创建。');
  }

  config.mcpServers['netsuite'] = {
    command: process.execPath,
    args: [SCRIPT_PATH],
    env: {},
  };

  try {
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(configFile, JSON.stringify(config, null, 2) + '\n');
  } catch (err) {
    console.log(`  ✗ 写入失败: ${err.message}`);
    console.log('    可手动创建/编辑该文件，内容如下:\n');
    console.log(JSON.stringify({ mcpServers: { netsuite: { command: process.execPath, args: [SCRIPT_PATH], env: {} } } }, null, 2));
    process.exit(1);
  }

  console.log(`  ✓ 已写入: ${configFile}\n`);
  console.log(`  写入内容:`);
  console.log(`    netsuite → ${process.execPath} ${SCRIPT_PATH}\n`);
  console.log(`  ╔══════════════════════════════════════════╗`);
  console.log(`  ║   ✓ 安装完成！                           ║`);
  console.log(`  ╚══════════════════════════════════════════╝\n`);
  console.log('  下一步:');
  console.log('    1. 完全退出 Kimi Work（托盘图标也要退出），重新打开');
  console.log('    2. 新开一个会话，输入 /mcp 或直接问:');
  console.log('       "帮我查询 NetSuite 里所有的 subsidiary"');
  console.log('    3. 首次调用时会请求工具授权，允许即可\n');
  console.log('  说明:');
  console.log('    - Token 与 WorkBuddy 共用 (~/.ns-mcp/tokens.json)');
  console.log('    - 任一客户端触发刷新，另一边也会用到新 token');
  console.log('    - 如 Kimi Work 的目录被更新覆盖，重跑本命令即可\n');
  process.exit(0);
}

const FORM_HTML = (existing) => `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>NetSuite MCP 配置</title>
<style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;background:#f0f2f5;color:#1a1a1a;min-height:100vh;display:flex;align-items:center;justify-content:center}
  .wrap{max-width:460px;width:100%;padding:16px}
  .card{background:#fff;border-radius:16px;padding:36px;box-shadow:0 4px 24px rgba(0,0,0,.06)}
  .logo{width:52px;height:52px;background:#1e40af;border-radius:12px;display:flex;align-items:center;justify-content:center;margin-bottom:20px;font-size:24px}
  h1{font-size:22px;font-weight:600;margin-bottom:6px}
  .sub{color:#888;font-size:13px;margin-bottom:28px}
  .field{margin-bottom:18px}
  label{display:block;font-size:13px;font-weight:500;color:#444;margin-bottom:5px}
  input{width:100%;padding:11px 14px;border:1px solid #ddd;border-radius:8px;font-size:13px;font-family:monospace;transition:border-color .2s}
  input:focus{outline:none;border-color:#1e40af;box-shadow:0 0 0 3px rgba(30,64,175,.1)}
  .btn{width:100%;padding:13px;background:#1e40af;color:#fff;border:none;border-radius:8px;font-size:15px;font-weight:600;cursor:pointer;transition:background .2s}
  .btn:hover{background:#1e3a8a}
  .btn:disabled{background:#aaa;cursor:not-allowed}
  .status{margin-top:14px;padding:11px 14px;border-radius:8px;font-size:13px;display:none}
  .status.show{display:block}
  .status.info{background:#eff6ff;color:#1e40af}
  .status.error{background:#fef2f2;color:#dc2626}
  .status.success{background:#f0fdf4;color:#16a34a}
  .hint{margin-top:22px;padding-top:18px;border-top:1px solid #f0f0f0;font-size:12px;color:#999;line-height:1.7}
  .hint b{color:#666}
</style>
</head>
<body>
<div class="wrap">
  <div class="card">
    <div class="logo">N</div>
    <h1>连接 NetSuite MCP</h1>
    <p class="sub">NetSuite MCP for WorkBuddy · 填写以下信息，一键连接</p>
    <p class="sub">填写以下信息，一键连接 NetSuite MCP 服务</p>
    <form id="form">
      <div class="field">
        <label>服务端点 URL</label>
        <input type="text" id="endpoint" placeholder="https://td3065115.suitetalk.api.netsuite.com/services/mcp/v1/all" value="${existing.endpoint || ''}" required>
      </div>
      <div class="field">
        <label>客户端 ID</label>
        <input type="text" id="clientId" placeholder="OAuth 2.0 Client ID" value="${existing.clientId || ''}" required>
      </div>
      <div class="field">
        <label>客户端密钥</label>
        <input type="password" id="clientSecret" placeholder="OAuth 2.0 Client Secret" value="${existing.clientSecret || ''}" required>
      </div>
      <button type="submit" class="btn" id="btn">连接</button>
    </form>
    <div class="status" id="status"></div>
    <div class="hint">
      <b>前提条件：</b><br>
      1. NetSuite 已启用 OAuth 2.0<br>
      2. Integration 勾选 Authorization Code Grant + Public Client<br>
      3. Redirect URI 已添加: <code>http://127.0.0.1:${PORT}/callback</code><br>
      4. 已安装 MCP Standard Tools SuiteApp<br>
      5. 使用非管理员角色登录授权
    </div>
  </div>
</div>
<script>
document.getElementById('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = document.getElementById('btn');
  const st = document.getElementById('status');
  btn.disabled = true; btn.textContent = '连接中...';
  st.className = 'status show info';
  st.textContent = '正在启动授权流程，浏览器即将打开 NetSuite 授权页...';
  try {
    const r = await fetch('/api/connect', {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({
        endpoint: document.getElementById('endpoint').value,
        clientId: document.getElementById('clientId').value,
        clientSecret: document.getElementById('clientSecret').value,
      }),
    });
    const d = await r.json();
    if (d.authUrl) {
      st.textContent = '浏览器已打开 NetSuite 授权页，请在页面中点击 Authorize...';
      window.location.href = d.authUrl;
    } else {
      st.className = 'status show error';
      st.textContent = d.error || '未知错误';
      btn.disabled = false; btn.textContent = '连接';
    }
  } catch(err) {
    st.className = 'status show error';
    st.textContent = '错误: ' + err.message;
    btn.disabled = false; btn.textContent = '连接';
  }
});
</script>
</body>
</html>`;

const SUCCESS_HTML = (accountId, expiresMin) => `<!DOCTYPE html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>连接成功</title>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;background:#f0f2f5;min-height:100vh;display:flex;align-items:center;justify-content:center}
.card{background:#fff;border-radius:16px;padding:40px;max-width:440px;box-shadow:0 4px 24px rgba(0,0,0,.06);text-align:center}
.icon{width:64px;height:64px;background:#16a34a;border-radius:50%;display:flex;align-items:center;justify-content:center;margin:0 auto 20px;font-size:32px;color:#fff}
h1{font-size:22px;margin-bottom:8px}
.info{color:#666;font-size:14px;margin-bottom:24px;line-height:1.8}
.info code{background:#f3f4f6;padding:2px 6px;border-radius:4px;font-size:12px}
.steps{text-align:left;background:#f8fafc;border-radius:8px;padding:18px;margin-bottom:20px}
.steps h3{font-size:13px;color:#444;margin-bottom:10px}
.steps ol{padding-left:20px;font-size:13px;color:#555;line-height:1.9}
.note{font-size:12px;color:#999}
</style></head>
<body>
<div class="card">
  <div class="icon">\u2713</div>
  <h1>连接成功！</h1>
  <div class="info">
    Account: <code>${accountId}</code><br>
    Token 有效期: ${expiresMin} 分钟（到期自动刷新）
  </div>
  <div class="steps">
    <h3>下一步</h3>
    <ol>
      <li><b>退出 WorkBuddy</b>（Cmd+Q，不是关窗口）</li>
      <li><b>重新打开 WorkBuddy</b></li>
      <li>进入 连接器 \u2192 自定义连接器 \u2192 找到 netsuite-mcp-workbuddy \u2192 点 Trust</li>
      <li>告诉 AI：「查询 NetSuite 的所有 subsidiary」测试连接</li>
    </ol>
  </div>
  <p class="note">Token 会自动刷新，无需重复配置。如需更换账号，重新运行 setup 即可。</p>
</div>
</body></html>`;

const ERROR_HTML = (title, detail) => `<!DOCTYPE html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>连接失败</title>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;background:#f0f2f5;min-height:100vh;display:flex;align-items:center;justify-content:center}
.card{background:#fff;border-radius:16px;padding:40px;max-width:440px;box-shadow:0 4px 24px rgba(0,0,0,.06)}
.icon{width:64px;height:64px;background:#dc2626;border-radius:50%;display:flex;align-items:center;justify-content:center;margin:0 auto 20px;font-size:32px;color:#fff}
h1{font-size:20px;margin-bottom:12px;text-align:center}
.detail{background:#fef2f2;border-radius:8px;padding:14px;margin-bottom:20px;font-size:13px;color:#dc2626;line-height:1.6;word-break:break-all}
.tips{text-align:left;font-size:12px;color:#888;line-height:1.8}
.tips b{color:#555}
</style></head>
<body>
<div class="card">
  <div class="icon">\u2717</div>
  <h1>${title}</h1>
  <div class="detail">${detail}</div>
  <div class="tips">
    <b>常见原因：</b><br>
    1. Redirect URI 未在 NetSuite Integration 中添加<br>
    2. Integration 未勾选 Authorization Code Grant 或 Public Client<br>
    3. 未安装 MCP Standard Tools SuiteApp<br>
    4. 使用了管理员账号授权（需用非管理员角色）<br>
    5. Account ID、Client ID 或 Secret 输入有误<br>
    <br>
    <b>排查方法：</b><br>
    - 检查 NetSuite Setup \u2192 Integration \u2192 Manage Integrations<br>
    - 确认 Redirect URI 为 <code>http://127.0.0.1:${PORT}/callback</code><br>
    - 确认 Scope 勾选了 NetSuite AI Connector Service<br>
  </div>
</div>
</body></html>`;

async function runWebSetup() {
  // Check for existing token to pre-fill form
  const existingToken = loadToken();
  const existing = existingToken ? {
    endpoint: existingToken.endpoint || '',
    clientId: existingToken.client_id || '',
    clientSecret: existingToken.client_secret || '',
  } : {};

  // OAuth state (stored between /api/connect and /callback)
  let pendingAuth = null;

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${HOST}:${PORT}`);

    // --- GET / : Show form ---
    if (url.pathname === '/' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(FORM_HTML(existing));
      return;
    }

    // --- POST /api/connect : Start OAuth flow ---
    if (url.pathname === '/api/connect' && req.method === 'POST') {
      try {
        const body = await readBody(req);
        const { endpoint, clientId, clientSecret } = JSON.parse(body);

        const accountId = extractAccountId(endpoint);
        if (!accountId) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: '无法从服务端点 URL 解析 Account ID，请检查格式' }));
          return;
        }

        const verifier = genVerifier();
        const challenge = genChallenge(verifier);
        const state = genState();
        const redirectUri = `http://${HOST}:${PORT}/callback`;

        pendingAuth = { accountId, clientId, clientSecret, verifier, state, redirectUri };

        const authUrl = new URL(buildAuthorizeUrl(accountId));
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('client_id', clientId);
        authUrl.searchParams.set('redirect_uri', redirectUri);
        authUrl.searchParams.set('scope', NS_SCOPE);
        authUrl.searchParams.set('code_challenge', challenge);
        authUrl.searchParams.set('code_challenge_method', 'S256');
        authUrl.searchParams.set('state', state);

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ authUrl: authUrl.toString() }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    // --- GET /callback : Handle OAuth callback ---
    if (url.pathname === '/callback' && req.method === 'GET') {
      const code = url.searchParams.get('code');
      const error = url.searchParams.get('error');
      const state = url.searchParams.get('state');

      if (error) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(ERROR_HTML('授权被拒绝', `NetSuite 返回错误: ${error}`));
        return;
      }

      if (!pendingAuth || state !== pendingAuth.state) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(ERROR_HTML('State 不匹配', '可能存在安全问题或会话已过期，请重新填写表单。'));
        return;
      }

      if (!code) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(ERROR_HTML('未收到授权码', '回调中没有 code 参数。'));
        return;
      }

      // Exchange code for token
      try {
        const tokenData = await exchangeCodeForToken({
          accountId: pendingAuth.accountId,
          clientId: pendingAuth.clientId,
          clientSecret: pendingAuth.clientSecret,
          code,
          verifier: pendingAuth.verifier,
          redirectUri: pendingAuth.redirectUri,
        });

        saveToken(tokenData);
        updateMcpConfig(SCRIPT_PATH);

        const expiresMin = Math.round((tokenData.expires_at - Date.now()) / 60000);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(SUCCESS_HTML(pendingAuth.accountId, expiresMin));
      } catch (err) {
        const detail = err.detail ? JSON.stringify(err.detail) : err.message;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(ERROR_HTML('Token 交换失败', detail));
      }

      pendingAuth = null;
      return;
    }

    // --- 404 ---
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<h2>404</h2>');
  });

  server.listen(PORT, HOST, () => {
    const url = `http://${HOST}:${PORT}`;
    console.log('\n  ========================================');
    console.log('  NetSuite MCP for WorkBuddy — 配置工具');
    console.log('  ========================================');
    console.log(`\n  配置页面: ${url}`);
    console.log('\n  正在打开浏览器...\n');
    openBrowser(url);
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`\n  端口 ${PORT} 被占用。`);
      console.error(`  可能上次的配置工具还在运行。`);
      console.error(`  运行 lsof -i :${PORT} 查看占用进程，杀掉后重试。`);
    } else {
      console.error('\n  启动失败: ' + err.message);
    }
    process.exit(1);
  });
}

// ============================================================
// Main Entry Point
// ============================================================

const args = process.argv.slice(2);

if (args.includes('--setup') || args.includes('-s')) {
  runWebSetup();
} else if (args.includes('--kimi')) {
  installKimiWork();
} else if (process.stdin.isTTY) {
  // Running directly without piped stdin — show help
  console.log('\n  NetSuite MCP Connector\n');
  console.log('  用法:');
  console.log('    node ns-mcp-connector.js --setup    # Web 配置界面（首次授权）');
  console.log('    node ns-mcp-connector.js --kimi     # 安装到 Kimi Work');
  console.log('    node ns-mcp-connector.js            # MCP 代理（由客户端自动调用）\n');
  console.log('  首次使用请先运行 --setup 完成配置。\n');
} else {
  // stdin is piped — running as MCP proxy (called by WorkBuddy)
  runProxy();
}
