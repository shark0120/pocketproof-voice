import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import twilio from 'twilio';
import WebSocket from 'ws';
import { Call } from '../src/dialogue.js';
import { deskRequest } from '../src/readback.js';
import { classify } from '../src/model.js';
import { semanticKind } from '../src/semantic.js';
import { createServer } from '../src/server.js';
import { scenarios, replay } from '../scripts/replay.js';

const origin = 'https://judge.example.invalid';
const token = 'synthetic-test-token';
const sign = (url, form = {}) => twilio.getExpectedTwilioSignature(token, url, form);
async function serve(t, options = { origin, token }) {
  const server = createServer(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}
function post(base, path, form, signature) {
  return fetch(base + path, { method: 'POST', body: new URLSearchParams(form),
    headers: { 'x-twilio-signature': signature || '' } });
}

test('Signed inbound webhook generates a bilingual keypad menu', async t => {
  const base = await serve(t);
  const form = { CallSid: 'CA-fictitious', From: '+12025550108' };
  const res = await post(base, '/voice', form, sign(origin + '/voice', form));
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /xml/);
  const xml = await res.text();
  for (const fragment of ['<Gather', 'action="/voice/language"', 'For English', '國語服務', 'actionOnEmptyResult="true"']) assert.ok(xml.includes(fragment));
});
test('Signed keypad choices set the WebSocket URL and matching speech providers', async t => {
  const base = await serve(t);
  for (const [digit, locale] of [['1','en'],['2','zh'],['','en'],['9',null]]) {
    const form = { Digits: digit };
    const result = await post(base, '/voice/language', form, sign(origin + '/voice/language', form));
    assert.equal(result.status, 200);
    const xml = await result.text();
    if (!locale) { assert.match(xml, /<Gather/); continue; }
    for (const fragment of ['<ConversationRelay', 'wss://judge.example.invalid/relay',
      'reportInputDuringAgentSpeech="any"', 'dtmfDetection="true"', 'interruptible="any"',
      'transcriptionProvider="Deepgram"', 'ttsProvider="Google"', 'speechModel="nova-2-general"',
      `transcriptionLanguage="${locale === 'zh' ? 'zh-TW' : 'en-US'}"`,
      `ttsLanguage="${locale === 'zh' ? 'cmn-TW' : 'en-US'}"`, `value="${locale}"`]) assert.ok(xml.includes(fragment), fragment);
  }
});
test('Live endpoints require signatures and never serve replay data', async t => {
  const base = await serve(t);
  assert.equal((await post(base, '/voice', {}, '')).status, 403);
  assert.equal((await post(base, '/voice/language', { Digits: '2' }, sign(origin + '/voice/language', { Digits: '1' }))).status, 403);
  assert.equal((await fetch(base + '/calls.json')).status, 404);
  const socket = new WebSocket(base.replace('http:', 'ws:') + '/relay');
  await assert.rejects(once(socket, 'open'), /403/);
});
test('Demo accepts only loopback Host and browser Origin', async t => {
  const base = await serve(t, { demo: true });
  assert.equal((await fetch(base + '/', { headers: { Origin: 'https://elsewhere.invalid' } })).status, 403);
  assert.equal((await fetch(base + '/')).status, 200);
  const socket = new WebSocket(base.replace('http:', 'ws:') + '/relay', { origin: 'https://elsewhere.invalid' });
  await assert.rejects(once(socket, 'open'), /403/);
});
for (const scenario of scenarios) {
  test('Signed WebSocket replay · ' + scenario.name, async t => {
    const base = await serve(t);
    const answers = await replay(base.replace('http:', 'ws:') + '/relay', scenario,
      { 'x-twilio-signature': sign(origin + '/relay') });
    for (const [i, answer] of answers.entries()) {
      // The agent may only speak a reference when the fixture explicitly expects it.
      const step = scenario.steps.filter(s => s.contains !== null)[i];
      const expected = step.contains;
      if (!/\d/.test(expected)) assert.doesNotMatch(answer.token, /\d/);
      assert.doesNotMatch(answer.token, /ribbon|crane|緞帶|紙鶴/i);
      if (deskRequest(step.send.voicePrompt ?? '')==='description') assert.equal(answer.token,expected);
      else assert.doesNotMatch(answer.token, /fox|leaf|狐狸|樹葉/i);
    }
  });
}
test('Prompt before setup closes the connection', async t => {
  const base = await serve(t, { demo: true });
  const socket = new WebSocket(base.replace('http:', 'ws:') + '/relay');
  await once(socket, 'open');
  const done = once(socket, 'close');
  socket.send(JSON.stringify({ type: 'prompt', last: true, voicePrompt: 'repeat' }));
  const [code] = await done;
  assert.equal(code, 1008);
});
test('A wrong private detail or a second uncertain answer refers to staff', () => {
  for (const clues of [['blue backpack with a fox patch', 'striped ribbon'],
    ['blue backpack with a fox patch', 'something small', 'I forget']]) {
    const call = new Call();
    for (const clue of clues) call.hear(clue);
    assert.match(call.lastReply, /information desk/);
    assert.doesNotMatch(call.hear('paper crane'), /\d/);
  }
});
test('A retraction removes old evidence even if the next private clue is correct', () => {
  const call = new Call();
  call.hear('My blue backpack has a fox patch');
  call.hear('Actually I was wrong about the patch.');
  assert.doesNotMatch(call.hear('A paper crane'), /\d/);
});
test('Uncertain guesses and negated private details do not disclose references', () => {
  for (const clue of ['It might be a paper crane.', 'It was not a paper crane.', '不是紙鶴', '也許是紙鶴']) {
    const call = new Call();
    call.hear('藍色書包，有狐狸布章');
    assert.doesNotMatch(call.hear(clue), /\d/);
  }
});
test('No detail transfers across calls or explicit restarts', () => {
  const a = new Call(), b = new Call();
  a.hear('A navy daypack with a fox on the front');
  assert.doesNotMatch(b.hear('a paper crane'), /\d/);
  assert.match(a.hear('start over'), /What did you lose/);
  assert.doesNotMatch(a.hear('a paper crane'), /\d/);
});
test('Classifier recognises functional descriptions and abstains on unknown speech', () => {
  assert.equal(classify('It was the thing I use to keep my tea hot.'), 'flask');
  assert.equal(classify('裝熱茶的瓶子忘在會場了'), 'flask');
  assert.equal(classify('hello there'), null);
});
test('A colored patch describes the patch rather than replacing the item color', () => {
  const en = new Call(), zh = new Call('zh');
  assert.match(en.hear('I lost a blue rucksack with a red fox patch'), /inside pocket/);
  assert.match(en.hear('A paper crane'), /4, 8, 2, 6/);
  zh.hear('我弄丟了藍色後背包');
  assert.match(zh.hear('上面繡著綠色的葉子'), /內袋/);
  assert.match(zh.hear('條紋緞帶'), /7、3、1、5/);
});
test('Accessory-only phrases cannot replace the previously identified family', () => {
  assert.equal(classify('green with a rubber loop'), null);
  const call = new Call();
  call.hear('The container for carrying coffee.', 'flask');
  assert.match(call.hear('green with a rubber loop'), /under the base/);
});
test('An unavailable semantic service falls back to a clarification', async () => {
  const hint = await semanticKind('A vessel for coffee', new AbortController().signal, 1);
  assert.equal(hint, null);
  assert.match(new Call().hear('A vessel for coffee', hint), /What kind/);
});
test('Mandarin incoming call follows the TwiML menu action into its advertised relay', async t => {
  const base = await serve(t);
  const first = await post(base, '/voice', {}, sign(origin + '/voice'));
  const [, action] = (await first.text()).match(/<Gather[^>]* action="([^"]+)"/);
  const digits = { Digits: '2' };
  const second = await post(base, action, digits, sign(origin + action, digits));
  const xml = await second.text();
  const [, endpoint] = xml.match(/<ConversationRelay[^>]* url="([^"]+)"/);
  const [, locale] = xml.match(/<Parameter name="locale" value="([^"]+)"/);
  const fixture = structuredClone(scenarios.find(s => s.id === 'mandarin-match'));
  fixture.steps[0].send.customParameters = { locale };
  const url = base.replace('http:', 'ws:') + new URL(endpoint).pathname;
  await replay(url, fixture, { 'x-twilio-signature': sign(endpoint) });
});
test('Interrupt discards an unfinished semantic inference before the next final prompt', async t => {
  let entered, release;
  const started = new Promise(resolve => { entered = resolve; });
  const base = await serve(t, {demo:true, inferKind: () => {
    entered();
    return new Promise(resolve => { release = resolve; });
  }});
  const ws = new WebSocket(base.replace('http:', 'ws:') + '/relay');
  try {
    await once(ws,'open');
    const send = m => ws.send(JSON.stringify(m));
    const greeting = once(ws,'message');
    send({type:'setup'});
    await greeting;
    const replies = [];
    ws.on('message', data => replies.push(JSON.parse(data).token));
    send({type:'prompt', last:true, voicePrompt:'The container for carrying coffee.'});
    await started;
    send({type:'interrupt', utteranceUntilInterrupt:''});
    const answer = once(ws,'message');
    send({type:'prompt', last:true, voicePrompt:'I lost a navy rucksack.'});
    await answer;
    release('flask');
    const barrier = once(ws,'pong');
    ws.ping();
    await barrier;
    assert.equal(replies.length, 1);
    assert.match(replies[0], /outside/);
  } finally { ws.terminate(); }
});
