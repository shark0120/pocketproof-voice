import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import WebSocket from 'ws';
import {createServer} from '../src/server.js';
import {isTranscriptNoise,TurnTiming} from '../src/turn-timing.js';

test('Only standalone filler and explicit noise annotations are filtered',()=>{
  for (const text of ['um…','Uh, um','嗯嗯','[noise]', '（背景音）','...']) assert.ok(isTranscriptNoise(text),text);
  for (const text of ['藍','狐','red','no','umbrella','um, a fox patch','嗯，有一隻紙鶴']) assert.equal(isTranscriptNoise(text),false,text);
});
test('Observed latency raises the window, clean turns decay it and storms have a ceiling',()=>{
  const timing=new TurnTiming();
  assert.equal(timing.delay(0),1200);
  timing.observeFinal(1800);
  assert.equal(timing.delay(0),2150);
  assert.equal(timing.delay(500),3200);
  for(let i=0;i<8;i++) timing.observeFinal(undefined);
  assert.equal(timing.delay(0),1200);
});
async function open(t, studio, inferKind) {
  const server=createServer({demo:true,inferKind});
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  const ws=new WebSocket('ws://127.0.0.1:'+server.address().port+(studio?'/studio/relay':'/relay'));
  await once(ws,'open');
  t.after(async()=>{ws.terminate(); await new Promise(resolve=>server.close(resolve));});
  const out=[];
  ws.on('message',data=>out.push(JSON.parse(data)));
  async function send(frame) {
    out.length=0;
    const ack=once(ws,'pong',{signal:AbortSignal.timeout(3000)});
    ws.send(JSON.stringify(frame)); ws.ping(); await ack;
    return [...out];
  }
  await send({type:'setup'});
  return send;
}
test('Switching language preserves evidence, translation cannot auto-release the code, and the studio masks private details',async t=>{
  const send=await open(t,true);
  const say=voicePrompt=>send({type:'prompt',voicePrompt,last:true});
  const digit=digit=>send({type:'dtmf',digit});
  await say('a blue rucksack with a fox patch');
  const changed=await digit('2');
  assert.equal(changed[0].transcriptionLanguage,'zh-TW');
  assert.equal(changed[0].voice,'cmn-TW-Standard-A');
  assert.equal(changed[1].stage,'inside');
  assert.equal(changed[1].locked.length,3);
  const [state,answer]=await say('嗯，口袋裡是紙鶴。');
  assert.equal(state.protected,true);
  assert.equal(state.locked.length,4);
  assert.deepEqual(state.publicClues,{kind:'pack',color:'blue',outside:'fox'});
  assert.doesNotMatch(JSON.stringify(state),/crane|紙鶴|4826/);
  assert.match(answer.token,/4、8、2、6/);
  const switched=await digit('1');
  assert.equal(switched[0].transcriptionLanguage,'en-US');
  assert.doesNotMatch(switched.at(-1).token,/\d/);
  assert.match((await digit('0')).at(-1).token,/4, 8, 2, 6/);
  const reset=await say('start over');
  assert.deepEqual(reset[0].locked,[]);
  assert.equal(reset[0].protected,false);
});
test('Filler and an empty barge-in leave an in-flight model request intact',async t=>{
  let complete;
  const send=await open(t,false,()=>new Promise(resolve=>{complete=resolve;}));
  await send({type:'prompt',last:true,voicePrompt:'The container for carrying coffee.'});
  await send({type:'interrupt',utteranceUntilInterrupt:''});
  await send({type:'prompt',last:true,voicePrompt:'um'});
  const pending=send({type:'info'});
  complete('flask');
  const out=await pending;
  assert.deepEqual(out.map(frame=>frame.token),['What color was it?']);
});
test('Live mode denies the studio socket and does not expose its state stream',async t=>{
  const server=createServer({origin:'https://judge.invalid',token:'synthetic-test-token'});
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const ws=new WebSocket('ws://127.0.0.1:'+server.address().port+'/studio/relay');
  await assert.rejects(once(ws,'open'),/404/);
});
