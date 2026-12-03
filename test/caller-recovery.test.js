import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import WebSocket from 'ws';
import { createServer } from '../src/server.js';

// Timing is part of the counterexample. Observe all outgoing frames, including
// unexpected ones, across a window longer than the 1.2-second recovery delay.
const observationMs = 1700;
async function connect(t, locale = 'en', inferKind) {
  const server = createServer({demo:true, inferKind});
  server.listen(0, '127.0.0.1');
  await once(server,'listening');
  const ws = new WebSocket('ws://127.0.0.1:' + server.address().port + '/relay');
  await once(ws,'open');
  t.after(async () => { ws.terminate(); await new Promise(resolve => server.close(resolve)); });
  const replies = [];
  ws.on('message', raw => replies.push(JSON.parse(raw).token));
  async function send(frame) {
    const seen = once(ws,'pong', {signal:AbortSignal.timeout(3000)});
    ws.send(JSON.stringify(frame));
    ws.ping();
    await seen;
  }
  await send({type:'setup',customParameters:{locale}});
  return { replies, send, prompt: (voicePrompt,last = true) => send({type:'prompt',voicePrompt,last}),
    cut: utteranceUntilInterrupt => send({type:'interrupt',utteranceUntilInterrupt,durationUntilInterruptMs:310}) };
}

test('A clipped question with no transcript returns once after silence', async t => {
  const c = await connect(t);
  await c.prompt('My navy rucksack.');
  const question = c.replies.at(-1);
  c.replies.length = 0;
  await c.cut('What would I see');
  await wait(observationMs);
  assert.deepEqual(c.replies,[question]);
  await c.cut('What would I see');
  await wait(observationMs);
  assert.deepEqual(c.replies,[question]);
});

test('Mandarin blank finals during a pause preserve the private question and evidence', async t => {
  const c = await connect(t,'zh');
  await c.prompt('藍色背包，上面有狐狸。');
  const question = c.replies.at(-1);
  c.replies.length = 0;
  await c.cut('您在內袋裡');
  await c.prompt(' ');
  await c.prompt('');
  await wait(observationMs);
  await c.prompt('一隻紙鶴。');
  assert.deepEqual(c.replies,[question,'取件編號，4、8、2、6。請到東門旁的二號櫃檯。']);
});

test('A real interim correction owns the turn during a long mid-sentence pause', async t => {
  const c = await connect(t);
  await c.prompt('My navy backpack.');
  c.replies.length = 0;
  await c.cut('What would I see');
  await c.prompt('A leaf',false);
  await wait(observationMs);
  await c.prompt('Actually it has a fox patch');
  assert.deepEqual(c.replies,['What small object did you leave in the inside pocket?']);
});

test('An interrupted pickup code is repeated only after an explicit request', async t => {
  const c = await connect(t,'zh');
  await c.prompt('藍色背包，上面有狐狸，裡面有紙鶴。');
  const verified = c.replies.at(-1);
  assert.match(verified,/4、8、2、6/);
  c.replies.length = 0;
  await c.cut('取件編號，4');
  await wait(observationMs);
  await c.prompt('可以再說一次取件編號嗎？');
  assert.deepEqual(c.replies,['需要重聽，請按零。',verified]);
});

test('A polite English repeat request leaves the search at the same question', async t => {
  const c = await connect(t);
  await c.prompt('My navy rucksack');
  const question = c.replies.at(-1);
  await c.prompt('Could you repeat that, please?');
  assert.equal(c.replies.at(-1),question);
  await c.prompt('A fox patch.');
  assert.match(c.replies.at(-1),/inside pocket/);
});

test('A discarded interim transcript allows the clipped question to return after an empty final', async t => {
  const c = await connect(t);
  await c.prompt('My navy backpack');
  const question = c.replies.at(-1);
  await c.cut('What would I see');
  c.replies.length = 0;
  await c.prompt('A leaf',false);
  await wait(observationMs);
  assert.deepEqual(c.replies,[]);
  await c.prompt('');
  await wait(observationMs);
  assert.deepEqual(c.replies,[question]);
});

test('Late playback telemetry and an empty final do not discard an already submitted model turn', async t => {
  let finish;
  const c = await connect(t,'en', () => new Promise(resolve => { finish = resolve; }));
  await c.prompt('The container for carrying coffee.');
  assert.equal(typeof finish,'function');
  await c.cut('Harbor Hall');
  await c.prompt('');
  finish('flask');
  await c.send({type:'info'});
  assert.equal(c.replies.at(-1),'What color was it?');
});
