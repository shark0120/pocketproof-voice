import assert from 'node:assert/strict';
import { once } from 'node:events';
import https from 'node:https';
import tls from 'node:tls';
import net from 'node:net';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import twilio from 'twilio';
import WebSocket from 'ws';
import { createServer } from '../src/server.js';
import { replay, scenarios } from './replay.js';

async function check(origin, token, ca) {
  assert.equal(new URL(origin).origin, origin);
  assert.equal(new URL(origin).protocol, 'https:');
  assert.ok(token, 'Set TWILIO_AUTH_TOKEN in the environment.');
  const sign = (url, form = {}) => twilio.getExpectedTwilioSignature(token, url, form);
  function request(path, form, signed = true) {
    const headers = {};
    if (form) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      if (signed) headers['x-twilio-signature'] = sign(origin + path, form);
    }
    return new Promise((resolve, reject) => {
      const req = https.request(origin + path, {
        method: form ? 'POST' : 'GET', headers, ca, signal: AbortSignal.timeout(10000)
      }, res => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { body += chunk; });
        res.on('error', reject);
        res.on('end', () => resolve({ status:res.statusCode, body }));
      });
      req.on('error', reject);
      req.end(form ? new URLSearchParams(form).toString() : undefined);
    });
  }
  assert.deepEqual(await request('/health'), { status:200, body:'ready' });
  assert.equal((await request('/')).status, 404);
  assert.equal((await request('/voice', {}, false)).status, 403);
  const menu = await request('/voice', {});
  assert.equal(menu.status, 200);
  assert.match(menu.body, /action="\/voice\/language"/);
  const endpoint = origin.replace(/^https:/, 'wss:') + '/relay';
  const unsigned = new WebSocket(endpoint, { ca, handshakeTimeout:5000 });
  await assert.rejects(once(unsigned, 'open'), /403/);
  console.log('PASS HTTPS health, private studio, signed menu and unsigned HTTP/WSS rejection');
  for (const [digit, id] of [['1','english-interrupt'],['2','mandarin-match'],['2','wrong-detail'],['1','bilingual-handoff']]) {
    const response = await request('/voice/language', { Digits:digit });
    const zh = digit === '2';
    const locale = zh ? 'zh' : 'en';
    assert.equal(response.status, 200);
    for (const fragment of ['<ConversationRelay', 'url="' + endpoint + '"', 'transcriptionProvider="Deepgram"',
      'ttsProvider="Google"', 'dtmfDetection="true"', 'speechModel="nova-2-general"',
      'ttsLanguage="' + (zh ? 'cmn-TW' : 'en-US') + '"', 'transcriptionLanguage="' + (zh ? 'zh-TW' : 'en-US') + '"',
      'name="locale" value="' + locale + '"']) assert.ok(response.body.includes(fragment), fragment);
    const scenario = structuredClone(scenarios.find(item => item.id === id));
    scenario.steps[0].send.customParameters = { locale };
    const replies = await replay(endpoint, scenario, { 'x-twilio-signature':sign(endpoint) }, undefined, ca);
    if (id === 'wrong-detail') assert.doesNotMatch(replies.map(reply => reply.token).join(' '), /(?:[0-9][\s,、-]*){4}|pickup reference is/i);
    console.log('PASS signed HTTPS language menu → WSS ' + id);
  }
}

async function local() {
  const dir = mkdtempSync(join(process.cwd(), '.preflight-'));
  const sockets = new Set();
  const key = join(dir,'key.pem'), cert = join(dir,'cert.pem');
  let backend, edge;
  try {
    const generation = spawnSync('openssl', ['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1',
      '-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert], { windowsHide:true, stdio:'pipe' });
    assert.equal(generation.status, 0, 'Local TLS rehearsal requires openssl on PATH.');
    const token = randomBytes(32).toString('hex');
    edge = tls.createServer({key:readFileSync(key), cert:readFileSync(cert)}, client => {
      const upstream = net.connect(backend.address().port, '127.0.0.1');
      for (const [socket, peer] of [[client,upstream],[upstream,client]]) {
        sockets.add(socket);
        socket.on('error', () => peer.destroy());
        socket.on('close', () => { sockets.delete(socket); peer.destroy(); });
      }
      client.pipe(upstream).pipe(client);
    });
    edge.listen(0, '127.0.0.1');
    await once(edge,'listening');
    const origin = 'https://127.0.0.1:' + edge.address().port;
    backend = createServer({ origin, token });
    backend.listen(0, '127.0.0.1');
    await once(backend, 'listening');
    await check(origin, token, readFileSync(cert));
  } finally {
    for (const socket of sockets) socket.destroy();
    backend?.close();
    edge?.close();
    rmSync(dir, { recursive:true, force:true });
  }
}
if (process.argv[2] === '--deployed') {
  await check(process.env.PUBLIC_BASE_URL, process.env.TWILIO_AUTH_TOKEN);
} else if (!process.argv[2] || process.argv[2] === '--local') {
  await local();
} else throw new Error('Use --local or --deployed.');
console.log('Synthetic HTTPS/WSS only. No telephone call placed.');
