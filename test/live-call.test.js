import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import WebSocket from 'ws';
import twilio from 'twilio';
import { Call, isGoodbye } from '../src/dialogue.js';
import { claudeClues } from '../src/llm.js';
import { createServer } from '../src/server.js';

async function connect(t, options = {}, locale = 'en') {
  const server = createServer({ demo:true, spokenMs:() => 0, idleMs:60000, ...options });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const ws = new WebSocket('ws://127.0.0.1:' + server.address().port + '/relay');
  await once(ws,'open');
  t.after(async () => { ws.terminate(); await new Promise(resolve => server.close(resolve)); });
  const frames = [];
  ws.on('message', raw => frames.push(JSON.parse(raw)));
  async function send(frame) {
    const seen = once(ws,'pong',{signal:AbortSignal.timeout(3000)});
    ws.send(JSON.stringify(frame)); ws.ping(); await seen;
  }
  await send({type:'setup',customParameters:{locale}});
  return { ws, frames, send, say:(voicePrompt,last=true) => send({type:'prompt',voicePrompt,last}) };
}
const open = () => { const c = new Call(); c.hear('blue backpack with a fox patch'); return c; };

test('Live TwiML asks for partial transcripts and names an end-of-call webhook', async t => {
  const token='synthetic-test-token', origin='https://judge.example.invalid';
  const server = createServer({token,origin});
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const post = (path,form,signed=true) => fetch('http://127.0.0.1:'+server.address().port+path,{method:'POST',body:new URLSearchParams(form),
    headers:{'x-twilio-signature':signed?twilio.getExpectedTwilioSignature(token,origin+path,form):''}});
  const xml = await (await post('/voice/language',{Digits:'1'})).text();
  assert.match(xml,/partialPrompts="true"/);
  assert.match(xml,/<Connect action="\/voice\/end" method="POST">/);
  assert.doesNotMatch(await (await post('/voice/end',{HandoffData:'finished'})).text(),/<Say/);
  assert.match(await (await post('/voice/end',{SessionStatus:'failed'})).text(),/information desk.*<Hangup/s);
  assert.equal((await post('/voice/end',{},false)).status,403);
});
test('A caller who talks over the question is not talked over', async t => {
  const c = await connect(t);
  await c.say('blue backpack');
  c.frames.length = 0;
  await c.send({type:'interrupt',utteranceUntilInterrupt:'What would I see'});
  await c.say('It has a',false);
  await wait(1700);
  assert.deepEqual(c.frames,[]);
  await c.say('It has a fox patch');
  assert.match(c.frames[0].token,/inside pocket/);
});
test('Spacing and punctuation in playback telemetry do not hide an interruption', async t => {
  const c = await connect(t);
  c.frames.length = 0;
  await c.send({type:'interrupt',utteranceUntilInterrupt:'Harbor Hall lost and found This is'});
  await wait(2100);
  assert.equal(c.frames.length,1);
});
test('Silence gets one prompt, then a farewell and an end message', async t => {
  const c = await connect(t,{idleMs:80});
  const greeting = c.frames[0].token;
  await wait(450);
  assert.deepEqual(c.frames.map(f => f.type),['text','text','text','end']);
  assert.equal(c.frames[1].token,'Are you still there? '+greeting);
  assert.match(c.frames[2].token,/end the call.*information desk/);
  assert.equal(c.frames[3].handoffData,'finished');
});
test('Speech between prompts resets the silence count; a released reference is not read out again', async t => {
  const c = await connect(t,{idleMs:150},'zh');
  await wait(200);
  await c.say('藍色背包，上面有狐狸，裡面有紙鶴。');
  assert.match(c.frames.at(-1).token,/4、8、2、6/);
  await wait(200);
  assert.equal(c.frames.at(-1).token,'需要重聽，請按零。');
  assert.equal(c.frames.filter(f => f.type==='end').length,0);
});
test('Goodbye ends the call; a relay error does not', async t => {
  const c = await connect(t,{idleMs:50});
  await c.send({type:'error',description:'Invalid message received'});
  await c.say('My navy rucksack');
  assert.match(c.frames.at(-1).token,/outside/);
  await c.say('Okay, thank you, bye.');
  await wait(120);
  assert.deepEqual(c.frames.slice(-2).map(f => f.type),['text','end']);
  for (const text of ["No, that's all, thanks.",'Thanks, goodbye','好的，謝謝，再見。']) assert.equal(isGoodbye(text),true,text);
  for (const text of ['Thank you','A green flask','','It was by the exit, okay','謝謝']) assert.equal(isGoodbye(text),false,text);
});
test('Everyday wording of the right private answer is accepted once', () => {
  for (const answer of ['Um, a paper crane','A small paper crane','My paper crane','I had a paper crane in there',
    'Like I said, a paper crane.','I put a paper crane inside']) assert.match(open().hear(answer),/4, 8, 2, 6/,answer);
  for (const answer of ['嗯，小小的紙鶴','我說過，紙鶴']) {
    const c = new Call('zh'); c.hear('藍色背包，上面有狐狸'); assert.match(c.hear(answer),/4、8、2、6/,answer);
  }
});
test('Tolerance does not extend to pictures, guesses, denials or other owners', () => {
  for (const answer of ['A picture of a paper crane','Maybe a paper crane','I never had a paper crane','not a paper crane',
    'A paper crane or a ribbon','My friend had a paper crane','A small box with a paper crane','小小的紙鶴照片']) {
    assert.doesNotMatch(open().hear(answer),/\d/,answer);
  }
});
test('Doubt about the call or the day keeps the description', () => {
  let c = new Call();
  assert.match(c.hear("I'm not sure who to talk to, but I lost my blue backpack"),/outside/);
  c = new Call();
  assert.match(c.hear('I lost a blue backpack yesterday or the day before'),/outside/);
  c = new Call();
  assert.doesNotMatch(c.hear('I lost a blue or green backpack'),/outside/);
  c = new Call();
  assert.doesNotMatch(c.hear("I'm not sure if it was blue, but it was a backpack"),/outside/);
});
test('A caller can ask for a person at any point without losing the search', () => {
  const c = new Call();
  assert.match(c.hear('Can I speak to a person please'),/information desk/);
  assert.match(c.hear('blue backpack'),/outside/);
  assert.match(new Call('zh').hear('我想找客服'),/服務台/);
});
test('Starting over cannot buy unlimited private guesses', () => {
  const c = new Call();
  for (let i=0;i<4;i++) { c.hear('blue backpack with a leaf patch'); c.hear('a coin'); c.hear('a key'); c.hear('start over'); }
  c.hear('blue backpack with a leaf patch');
  assert.match(c.hear('striped ribbon'),/can’t check any more/);
  assert.equal(c.reference,null);
  const d = new Call();
  d.hear('blue backpack with a leaf patch');
  for (let i=0;i<4;i++) { d.hear('paper crane'); d.hear('not leaf, fox'); d.hear('a coin'); d.hear('not fox, leaf'); }
  d.hear('striped ribbon');
  assert.equal(d.reference,null);
});

const stub = (output,stop_reason='end_turn') => {
  const calls = [];
  return { calls, messages:{ create:async (body,options) => { calls.push({body,options});
    if (output instanceof Error) throw output;
    return {stop_reason,content:[{type:'thinking',thinking:''},{type:'text',text:typeof output==='string'?output:JSON.stringify(output)}]}; } } };
};
test('Claude labels are limited to the public vocabulary and its failures become ordinary questions', async () => {
  const live = new AbortController().signal;
  const good = stub({kind:'pack',color:'blue',outside:'unknown'});
  assert.deepEqual(await claudeClues({client:good})('the thing I carry my books in',live),{kind:'pack',color:'blue'});
  assert.doesNotMatch(JSON.stringify(good.calls[0].body),/4826|7315|2954|crane|ribbon|dots/);
  assert.equal(good.calls[0].options.signal,live);
  assert.deepEqual(await claudeClues({client:stub({kind:'pack',color:'4826',outside:'crane'})})('x',live),{kind:'pack'});
  for (const bad of [stub({kind:'unknown',color:'unknown',outside:'unknown'}),stub('{"kind":'),stub({kind:'pack'},'refusal'),
    stub({kind:'pack'},'max_tokens'),stub(new Error('timeout'))]) assert.equal(await claudeClues({client:bad})('x',live),null);
});
test('Claude helps with public clues only; a private answer never reaches it', async t => {
  const seen = [];
  const c = await connect(t,{inferClues:async text => { seen.push(text); return seen.length===1 ? {kind:'pack',color:'blue'} : {outside:'fox'}; }});
  await c.say('The thing I carry my books to class in, sort of ocean colored');
  assert.match(c.frames.at(-1).token,/outside/);
  await c.say('A little orange animal with a bushy tail');
  assert.match(c.frames.at(-1).token,/inside pocket/);
  await c.say('Something I folded myself');
  assert.match(c.frames.at(-1).token,/own words/);
  await c.say('A paper crane');
  assert.match(c.frames.at(-1).token,/4, 8, 2, 6/);
  assert.equal(seen.length,2);
});
test('A new sentence cancels a slow Claude reply', async t => {
  let aborted = false;
  const c = await connect(t,{inferClues:(text,signal) => new Promise(resolve => signal.addEventListener('abort',() => { aborted = true; resolve({kind:'flask'}); }))});
  await c.say('It is for carrying things');
  await c.say('A blue backpack');
  assert.equal(aborted,true);
  assert.match(c.frames.at(-1).token,/outside/);
});
