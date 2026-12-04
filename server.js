const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DEFAULT_SETTINGS, todayStr, fetchExamDigest } = require('./collector');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const STORE_PATH = path.join(ROOT, 'personal_store.json');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
};

function readStore() {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
      return {
        pinHash: parsed.pinHash || null,
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
        state: parsed.state || null,
        digests: parsed.digests || {}
      };
    }
  } catch (_) {}
  return { pinHash: null, settings: { ...DEFAULT_SETTINGS }, state: null, digests: {} };
}

function writeStore(store) {
  fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
}

function hashPin(pin) {
  return crypto.createHash('sha256').update(`ga-hub:${pin}`).digest('hex');
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) {
        req.destroy();
        return reject(new Error('Body too large'));
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const reqPath = urlObj.pathname;

  if (reqPath === '/api/health') {
    const store = readStore();
    return sendJson(res, 200, {
      ok: true,
      hasPin: Boolean(store.pinHash),
      settings: store.settings,
      date: todayStr()
    });
  }

  if (reqPath === '/api/settings' && req.method === 'GET') {
    return sendJson(res, 200, { settings: readStore().settings });
  }

  if (reqPath === '/api/settings' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const store = readStore();
      store.settings = {
        examOnly: body.examOnly !== undefined ? Boolean(body.examOnly) : store.settings.examOnly,
        targetExams: Array.isArray(body.targetExams) && body.targetExams.length > 0
          ? body.targetExams
          : store.settings.targetExams
      };
      writeStore(store);
      return sendJson(res, 200, { ok: true, settings: store.settings });
    } catch (e) {
      return sendJson(res, 400, { error: e.message });
    }
  }

  if (reqPath === '/api/pin/verify' && req.method === 'POST') {
    try {
      const { pin } = await readJsonBody(req);
      const store = readStore();
      if (!store.pinHash) return sendJson(res, 200, { ok: true });
      return sendJson(res, 200, { ok: store.pinHash === hashPin(String(pin || '')) });
    } catch (e) {
      return sendJson(res, 400, { error: e.message });
    }
  }

  if (reqPath === '/api/pin/set' && req.method === 'POST') {
    try {
      const { currentPin, newPin } = await readJsonBody(req);
      const store = readStore();
      if (store.pinHash && store.pinHash !== hashPin(String(currentPin || ''))) {
        return sendJson(res, 403, { error: 'Current PIN is incorrect.' });
      }
      store.pinHash = newPin ? hashPin(String(newPin)) : null;
      writeStore(store);
      return sendJson(res, 200, { ok: true, hasPin: Boolean(store.pinHash) });
    } catch (e) {
      return sendJson(res, 400, { error: e.message });
    }
  }

  if (reqPath === '/api/state' && req.method === 'GET') {
    const store = readStore();
    return sendJson(res, 200, {
      state: store.state,
      hasPin: Boolean(store.pinHash),
      settings: store.settings
    });
  }

  if (reqPath === '/api/state' && req.method === 'POST') {
    try {
      const { state } = await readJsonBody(req);
      const store = readStore();
      store.state = state;
      writeStore(store);
      return sendJson(res, 200, { ok: true });
    } catch (e) {
      return sendJson(res, 400, { error: e.message });
    }
  }

  if (reqPath === '/api/daily-digest' && req.method === 'GET') {
    const date = urlObj.searchParams.get('date') || todayStr();
    const store = readStore();
    const availableDates = Object.keys(store.digests).sort().reverse();
    return sendJson(res, 200, {
      date,
      availableDates,
      settings: store.settings,
      digest: store.digests[date] || null
    });
  }

  if (reqPath === '/api/collect-news' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const store = readStore();
      if (body.examOnly !== undefined || Array.isArray(body.targetExams)) {
        store.settings = {
          examOnly: body.examOnly !== undefined ? Boolean(body.examOnly) : store.settings.examOnly,
          targetExams: Array.isArray(body.targetExams) && body.targetExams.length > 0
            ? body.targetExams
            : store.settings.targetExams
        };
        writeStore(store);
      }
      const digest = await fetchExamDigest(store.settings);
      if (digest.items.length > 0) {
        store.digests[digest.date] = digest;
        writeStore(store);
      }
      return sendJson(res, 200, {
        ok: true,
        digest,
        settings: store.settings,
        availableDates: Object.keys(store.digests).sort().reverse()
      });
    } catch (e) {
      return sendJson(res, 500, { ok: false, error: e.message });
    }
  }

  const rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
  const filePath = path.join(ROOT, rel);
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      return res.end('Not found');
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Personal Daily GA Hub running at http://127.0.0.1:${PORT}`);
});
