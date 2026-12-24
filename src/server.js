import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import twilio from 'twilio';
import { WebSocketServer } from 'ws';
import { attachRelay } from './relay.js';
import { menu, connect, afterCall } from './voice.js';
import { semanticKind } from './semantic.js';
import { claudeClues } from './llm.js';

const demoFiles = new Map([
  ['/', ['../demo/index.html', 'text/html']],
  ['/studio.js', ['../demo/studio.js', 'text/javascript']],
  ['/listening.js', ['../demo/listening.js', 'text/javascript']],
  ['/audition', ['../demo/audition.html', 'text/html']],
  ...['correction-audio-cues','correction-asr','audio-before','audio-after'].map(name=>
    ['/'+name+'.json',['../evidence/'+name+'.json','application/json']]),
  ['/bilingual-calls.json', ['../media/bilingual-calls.json', 'application/json']],
  ['/studio.css', ['../demo/studio.css', 'text/css']],
  ['/calls.json', ['../demo/calls.json', 'application/json']]
]);
function isLocal(req) {
  return /^127\.0\.0\.1(?::\d+)?$/.test(req.headers.host || '') &&
    (!req.headers.origin || req.headers.origin === 'http://' + req.headers.host);
}
function respond(res, status, body = '', type = 'text/plain') {
  res.writeHead(status, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff' }).end(body);
}
async function readForm(req) {
  let bytes = 0;
  const chunks = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 32768) throw new Error('Large form');
    chunks.push(chunk);
  }
  const params = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
  const form = Object.create(null);
  for (const key of new Set(params.keys())) {
    const values = params.getAll(key);
    form[key] = values.length === 1 ? values[0] : values;
  }
  return form;
}

export function createServer({ demo = false, origin, token, inferKind, inferClues, idleMs, spokenMs } = {}) {
  if (!demo && (!token || !origin || new URL(origin).protocol !== 'https:' || new URL(origin).origin !== origin)) {
    throw new Error('Set TWILIO_AUTH_TOKEN and PUBLIC_BASE_URL (HTTPS origin, no path or final slash).');
  }
  const base = demo ? 'https://offline.invalid' : origin;
  const server = http.createServer(async (req, res) => {
    try {
      if (demo && !isLocal(req)) return respond(res, 403);
      if (req.method === 'GET' && req.url === '/health') return respond(res, 200, 'ready');
      if (demo && req.method === 'GET' && ['/bilingual-calls.wav','/correction-audition.wav','/private-repair.wav','/readback.wav'].includes(req.url)) {
        const wav = await readFile(new URL('../media'+req.url, import.meta.url));
        const headers = { 'Content-Type': 'audio/wav', 'Accept-Ranges': 'bytes' };
        if (!req.headers.range) {
          return res.writeHead(200, { ...headers, 'Content-Length': wav.length }).end(wav);
        }
        const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
        const start = Number(range?.[1]);
        const end = Math.min(wav.length - 1, Number(range?.[2] || wav.length - 1));
        if (!range || start > end) return res.writeHead(416, { 'Content-Range': 'bytes */' + wav.length }).end();
        return res.writeHead(206, { ...headers, 'Content-Length': end - start + 1,
          'Content-Range': `bytes ${start}-${end}/${wav.length}` }).end(wav.subarray(start, end + 1));
      }
      if (demo && req.method === 'GET' && demoFiles.has(req.url)) {
        const [file, type] = demoFiles.get(req.url);
        return respond(res, 200, await readFile(new URL(file, import.meta.url)), type);
      }
      if (!demo && req.method === 'POST' && ['/voice', '/voice/language', '/voice/end'].includes(req.url)) {
        if (!/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers['content-type'] ?? '')) {
          return respond(res, 415);
        }
        const form = await readForm(req);
        if (!twilio.validateRequest(token, req.headers['x-twilio-signature'], base + req.url, form)) {
          return respond(res, 403);
        }
        return respond(res, 200, req.url === '/voice' ? menu()
          : req.url === '/voice/end' ? afterCall(form.HandoffData) : connect(base, form.Digits), 'text/xml');
      }
      respond(res, 404);
    } catch { respond(res, 400); }
  });
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 16384, perMessageDeflate: false });
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    const studio = demo && req.url === '/studio/relay';
    if (!studio && req.url !== '/relay') return socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
    const urls = [base + '/relay', base.replace(/^https:/, 'wss:') + '/relay'];
    const allowed = demo ? isLocal(req) : urls.some(url => [url, url + '/'].some(candidate =>
      twilio.validateRequest(token, req.headers['x-twilio-signature'], candidate, {})));
    if (!allowed) return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    sockets.handleUpgrade(req, socket, head, ws => attachRelay(ws, inferKind, studio, { inferClues, idleMs, spokenMs }));
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const demo = process.argv.includes('--demo');
  const port = Number(process.env.PORT || 3040);
  const host = demo ? '127.0.0.1' : (process.env.HOST || '127.0.0.1');
  const server = createServer({ demo, origin: process.env.PUBLIC_BASE_URL, token: process.env.TWILIO_AUTH_TOKEN,
    inferKind: process.env.POCKETPROOF_SEMANTIC === '1' ? semanticKind : undefined,
    inferClues: process.env.POCKETPROOF_CLAUDE === '1' ? claudeClues({ model: process.env.POCKETPROOF_MODEL }) : undefined });
  server.listen(port, host, () => console.log(demo ? `Offline call studio: http://${host}:${server.address().port}` :
    `Voice webhook listening on ${host}:${server.address().port}`));
}
