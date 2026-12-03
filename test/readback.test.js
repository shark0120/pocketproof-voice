import assert from 'node:assert/strict';
import test from 'node:test';
import {once} from 'node:events';
import WebSocket from 'ws';
import {Call} from '../src/dialogue.js';
import {createServer} from '../src/server.js';

const recap='Which details did you hear from me?';
test('Only caller-named public slots are spoken, including after a semantic suggestion',()=>{
  const c=new Call();
  c.hear('The green container for carrying coffee.','flask');
  assert.equal(c.hear(recap),'I heard green. '+c.line('outside'));
  c.hear('A rubber strap.');
  assert.equal(c.hear(recap),'I heard green, a rubber strap. '+c.line('base'));
  c.hear('Three dots.');
  assert.doesNotMatch(c.hear(recap),/dot|flask|\d/);
  c.hear('start over');
  assert.match(c.hear(recap),/no confirmed public details/);
});
test('A disputed, inferred or private-context value cannot appear in the summary',()=>{
  const c=new Call();
  c.hear('A navy backpack with a fox patch.');
  c.hear('I was wrong.');
  assert.equal(c.hear(recap),'I have no confirmed public details to read back yet. '+c.line('correction'));
  c.hear('The patch is a leaf.');
  assert.doesNotMatch(c.hear(recap),/fox|leaf patch/);
  c.hear('start over');
  c.hear('Inside the pocket was something blue.');
  assert.doesNotMatch(c.hear(recap),/I heard blue/);
});
for(const [locale,request,lastDesk,number] of [
  ['en','Could you read back my description?','What did you just say?','Please repeat the pickup number.'],
  ['zh','可以跟我核對一下我剛才的描述嗎？','您剛才說了什麼？','請重複編號。']
]) {
  test(locale+' distinguishes the caller, the desk, and the pickup number',()=>{
    const c=new Call(locale);
    const previous=c.hear('blue backpack with a leaf patch');
    assert.equal(c.hear(lastDesk),previous);
    const summary=c.hear(request);
    assert.doesNotMatch(summary,/\d|ribbon|緞帶/);
    assert.notEqual(summary,previous);
    assert.equal(c.hear(lastDesk),summary);
    assert.doesNotMatch(c.hear(number),/\d/);
    c.hear('striped ribbon');
    assert.doesNotMatch(c.hear(lastDesk),/\d/);
    assert.doesNotMatch(c.hear(request),/\d|ribbon|緞帶/);
    assert.match(c.hear(number),/7[,、] ?3[,、] ?1[,、] ?5/);
  });
}
test('Any number of readbacks preserves one remaining private retry across a language switch',()=>{
  const c=new Call();
  c.hear('blue backpack with a leaf patch');
  c.hear('A souvenir');
  for(let i=0;i<3;i++) {
    c.hear(recap);
    assert.equal(c.privateRetry,true);
  }
  c.switchLanguage(true);
  assert.match(c.hear('你剛才聽到我說了哪些特徵？'),/換個說法/);
  assert.match(c.hear('條紋緞帶的照片。'),/服務台/);
  c.hear(recap);
  c.hear('條紋緞帶。');
  assert.equal(c.reference,null);
});
test('Pending lookup survives a partial readback, and releases no inferred family in a later recap',async t=>{
  const started=Promise.withResolvers(), result=Promise.withResolvers();
  const server=createServer({demo:true,inferKind:()=>{started.resolve();return result.promise;}});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const ws=new WebSocket('ws://127.0.0.1:'+server.address().port+'/relay');
  t.after(async()=>{ws.terminate();await new Promise(resolve=>server.close(resolve));});
  await once(ws,'open');
  const frames=[];
  ws.on('message',raw=>frames.push(JSON.parse(raw)));
  async function send(event){
    const pong=once(ws,'pong',{signal:AbortSignal.timeout(3000)});
    ws.send(JSON.stringify(event));ws.ping();await pong;
  }
  await send({type:'setup',customParameters:{locale:'en'}});
  await send({type:'prompt',last:true,voicePrompt:'The green container for carrying coffee.'});
  await started.promise;
  await send({type:'prompt',last:false,voicePrompt:'Which details'});
  result.resolve('flask');
  await send({type:'dtmf',digit:'2'});
  assert.deepEqual(frames.map(f=>f.type),['text','language']);
  await send({type:'prompt',last:true,voicePrompt:recap});
  assert.equal(frames.filter(f=>f.type==='text').length,3);
  assert.match(frames.at(-2).token,/正在處理/);
  assert.match(frames.at(-1).token,/外觀/);
  await send({type:'prompt',last:true,voicePrompt:recap});
  assert.match(frames.at(-1).token,/綠色/);
  assert.doesNotMatch(frames.at(-1).token,/瓶|壺|杯|\d/);
});
