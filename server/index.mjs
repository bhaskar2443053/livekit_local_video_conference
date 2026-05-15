import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const appRoot = path.resolve(__dirname, '..');
const publicDir = path.join(appRoot, 'public');

const port = Number(process.env.PORT || 3000);
const apiKey = process.env.LIVEKIT_API_KEY || 'devkey';
const apiSecret = process.env.LIVEKIT_API_SECRET || 'secret';
const defaultRoom = process.env.DEFAULT_ROOM || 'lan-room';

const server = http.createServer(async (req, res) => {
  try {
    await route(req, res);
  } catch (error) {
    console.error(error);
    sendJson(res, 500, { error: 'Internal server error' });
  }
});

server.listen(port, '0.0.0.0', () => {
  console.log(`LAN video conference app listening on ${port}`);
});

async function route(req, res) {
  const url = new URL(req.url || '/', 'http://localhost');

  if (req.method === 'GET' && url.pathname === '/api/health') {
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'GET' && url.pathname === '/api/config') {
    return sendJson(res, 200, {
      defaultRoom,
      wsUrl: inferLiveKitUrl(req),
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/token') {
    return handleToken(req, res);
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    return serveStatic(req, res, url.pathname);
  }

  sendJson(res, 405, { error: 'Method not allowed' });
}

async function handleToken(req, res) {
  const body = await readJson(req);
  const room = normalizeRoom(body?.room || defaultRoom);
  const name = normalizeName(body?.name);

  if (!room) {
    return sendJson(res, 400, { error: 'Room must use letters, numbers, dash, or underscore.' });
  }

  if (!name) {
    return sendJson(res, 400, { error: 'Name is required.' });
  }

  const identity = `${slug(name)}-${crypto.randomUUID().slice(0, 8)}`;
  const token = createLiveKitToken({
    identity,
    name,
    room,
    ttlSeconds: 6 * 60 * 60,
  });

  sendJson(res, 200, {
    token,
    wsUrl: inferLiveKitUrl(req),
    room,
    identity,
  });
}

async function serveStatic(req, res, requestPath) {
  const cleanPath = decodeURIComponent(requestPath).replace(/^\/+/, '');
  const candidate = cleanPath ? path.join(publicDir, cleanPath) : path.join(publicDir, 'index.html');
  const resolved = path.resolve(candidate);
  const safePath = resolved.startsWith(publicDir) ? resolved : path.join(publicDir, 'index.html');

  let filePath = safePath;
  try {
    const stat = await fs.stat(filePath);
    if (stat.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
    }
  } catch {
    filePath = path.join(publicDir, 'index.html');
  }

  const data = await fs.readFile(filePath);
  res.writeHead(200, {
    'Content-Type': contentType(filePath),
    'Cache-Control': cacheHeader(filePath),
    'X-Content-Type-Options': 'nosniff',
  });

  if (req.method !== 'HEAD') {
    res.end(data);
  } else {
    res.end();
  }
}

function createLiveKitToken({ identity, name, room, ttlSeconds }) {
  const now = Math.floor(Date.now() / 1000);
  const header = {
    alg: 'HS256',
    typ: 'JWT',
  };
  const payload = {
    exp: now + ttlSeconds,
    iss: apiKey,
    sub: identity,
    nbf: now,
    name,
    video: {
      room,
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    },
    metadata: '',
  };

  const encodedHeader = base64Url(JSON.stringify(header));
  const encodedPayload = base64Url(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = crypto
    .createHmac('sha256', apiSecret)
    .update(signingInput)
    .digest('base64url');

  return `${signingInput}.${signature}`;
}

function inferLiveKitUrl(req) {
  const forwardedProto = header(req, 'x-forwarded-proto');
  const forwardedHost = header(req, 'x-forwarded-host');
  const protocol = forwardedProto || 'http';
  const host = forwardedHost || header(req, 'host');
  return `${protocol === 'https' ? 'wss' : 'ws'}://${host}`;
}

function header(req, name) {
  const value = req.headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

async function readJson(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 16 * 1024) {
      throw new Error('Request body too large');
    }
  }

  if (!body) return {};
  return JSON.parse(body);
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(payload));
}

function base64Url(value) {
  return Buffer.from(value).toString('base64url');
}

function normalizeRoom(value) {
  const room = String(value || '').trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(room)) return '';
  return room;
}

function normalizeName(value) {
  return String(value || '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 64);
}

function slug(value) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'guest';
}

function contentType(filePath) {
  const ext = path.extname(filePath);
  return {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.crt': 'application/x-x509-ca-cert',
    '.txt': 'text/plain; charset=utf-8',
  }[ext] || 'application/octet-stream';
}

function cacheHeader(filePath) {
  return filePath.includes(`${path.sep}vendor${path.sep}`)
    ? 'public, max-age=31536000, immutable'
    : 'no-cache';
}
