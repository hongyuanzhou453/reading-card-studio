// Reading Card Studio — 本地静态服务 + DeepSeek API 代理
// 零 npm 依赖，Node >= 18（内置 fetch）。仅监听 127.0.0.1，自用工具。
const http = require('http');
const fs = require('fs');
const path = require('path');

const portArgIdx = process.argv.findIndex((a) => a === '--port' || a === '-p');
const PORT = (portArgIdx !== -1 && Number(process.argv[portArgIdx + 1]))
  || Number(process.env.PORT)
  || 4870;
const ROOT = path.join(__dirname, 'public');
const API_TIMEOUT_MS = 300_000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(body);
}

function readBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('请求体过大（>2MB），请缩短原文'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handleGenerate(req, res) {
  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch (e) {
    return sendJson(res, 400, { error: '请求体不是合法 JSON：' + e.message });
  }

  const { apiKey, baseUrl, payload } = body || {};
  if (!apiKey || typeof apiKey !== 'string') {
    return sendJson(res, 400, { error: '缺少 API key。请在右上角「设置」里填入 DeepSeek API key。' });
  }
  if (!payload || !payload.model || !Array.isArray(payload.messages)) {
    return sendJson(res, 400, { error: 'payload 缺少 model / messages' });
  }
  const base = (baseUrl || 'https://api.deepseek.com').replace(/\/+$/, '');
  // 要求 https 是为了防止 API key 明文过网。环回地址不过网，
  // 放行 http 才能接本地模型（Ollama / LM Studio）和做离线联调。
  // 用 URL 解析而不是字符串前缀匹配，否则 http://127.0.0.1.evil.com 会被误放行。
  let host = '';
  try { host = new URL(base).hostname; } catch { /* 下面统一报错 */ }
  const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  if (!/^https:\/\//.test(base) && !(/^http:\/\//.test(base) && isLoopback)) {
    return sendJson(res, 400, {
      error: 'API 地址必须是 https://（本地环回地址可用 http://，如 http://127.0.0.1:11434）',
    });
  }

  try {
    const upstream = await fetch(base + '/chat/completions', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + apiKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
    const text = await upstream.text();
    res.writeHead(upstream.status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(text);
  } catch (e) {
    const msg = e.name === 'TimeoutError'
      ? `上游 API 超时（${API_TIMEOUT_MS / 1000}s）`
      : '请求上游 API 失败：' + e.message;
    sendJson(res, 502, { error: msg });
  }
}

function serveStatic(req, res) {
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end('400 Bad Request');
  }
  let filePath = path.normalize(path.join(ROOT, urlPath === '/' ? 'index.html' : urlPath));
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('Not Found: ' + urlPath);
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/api/generate') return handleGenerate(req, res);
  if (req.method === 'GET' && req.url === '/api/health') return sendJson(res, 200, { ok: true });
  if (req.method === 'GET') return serveStatic(req, res);
  res.writeHead(405);
  res.end();
});

server.requestTimeout = API_TIMEOUT_MS + 10_000;
server.headersTimeout = API_TIMEOUT_MS + 15_000;

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`端口 ${PORT} 已被占用：可能已有一个 Reading Card Studio 在运行`
      + `（直接打开 http://127.0.0.1:${PORT} 即可），`
      + `或用 lsof -i :${PORT} 找到旧进程 kill 后重启。`);
  } else {
    console.error('服务启动失败：', e.message);
  }
  process.exit(1);
});

// 常驻本地小工具，单个请求的漏网异常不应拖垮整个进程
process.on('uncaughtException', (e) => {
  console.error('uncaught:', e);
});

function shutdown() {
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Reading Card Studio → http://127.0.0.1:${PORT}`);
});
