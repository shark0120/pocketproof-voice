import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import WebSocket from 'ws';
import { createServer } from '../src/server.js';

async function exercise(url, profile, seed) {
  const ws = new WebSocket(url);
  await once(ws,'open');
  const heard = [];
  ws.on('message', raw => heard.push({at:performance.now(), ...JSON.parse(raw)}));
  async function send(frame) {
    const ack = once(ws,'pong',{signal:AbortSignal.timeout(4000)});
    ws.send(JSON.stringify(frame));
    ws.ping();
    await ack;
  }
  const say = (voicePrompt,last=true) => send({type:'prompt',voicePrompt,last});
  const cut = prefix => send({type:'interrupt',utteranceUntilInterrupt:prefix,durationUntilInterruptMs:200});
  const zh = seed % 2 === 1;
  const describe = zh ? '我的藍色背包有狐狸。' : 'A blue backpack with a fox patch.';
  try {
    await send({type:'setup',customParameters:{locale:zh?'zh':'en'}});
    if (profile === 'jitter') {
      await cut(heard.at(-1).token.slice(0,4));
      await sleep(700 + ((seed*73)%300));
      await say(zh?'我的藍色':'A blue',false);
      await sleep(720 + ((seed*59)%270));
    }
    await say(describe);
    const question = heard.at(-1).token;
    await cut(question.slice(0,4));
    const start = performance.now();
    const at = async ms => sleep(Math.max(0,start+ms-performance.now()));
    heard.length = 0;
    const noise = ['嗯','um','[noise]','uh','（背景音）','…'];
    if (profile === 'noise' || profile === 'storm') {
      const count = profile === 'storm' ? 45 : 12;
      for (let i=0;i<count;i++) {
        await at(80*i+25+((seed*13+i*23)%40));
        await say(noise[(seed+i)%noise.length], i%3!==0);
      }
    }
    if (profile === 'quiet' || profile === 'storm') {
      await at(profile==='quiet' ? 1800 : 3850);
      const elapsed = heard[0]?.at-start;
      const min = profile==='quiet' ? 1100 : 2200;
      const max = profile==='quiet' ? 1650 : 3450;
      return {pass:heard.length===1 && heard[0].token===question && elapsed>=min && elapsed<=max,
        early:0, released:0, unexpected:heard.filter(m=>m.token!==question).length};
    }
    await at(1350 + ((seed*71)%390));
    const early = heard.length;
    await say(zh?'一隻紙鶴。':'An origami crane.');
    const released = Number(/4[,、] ?8[,、] ?2[,、] ?6/.test(heard.at(-1)?.token));
    return {pass:early===0 && released===1,early,released,unexpected:0};
  } finally { ws.terminate(); }
}

test('48 parallel bilingual calls under fixed-seed noise bursts and delayed final transcripts', async t => {
  const server=createServer({demo:true});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const url='ws://127.0.0.1:'+server.address().port+'/relay';
  const totals=Object.fromEntries(await Promise.all(['quiet','noise','jitter','storm'].map(async profile=>{
    const rows=await Promise.all(Array.from({length:12},(_,seed)=>exercise(url,profile,seed)));
    const sum=key=>rows.reduce((n,row)=>n+Number(row[key]),0);
    return [profile,{passed:sum('pass'),earlyReplies:sum('early'),verified:sum('released'),unexpected:sum('unexpected')}];
  })));
  console.log('STRESS '+JSON.stringify(totals));
  assert.equal(Object.values(totals).reduce((n,x)=>n+x.passed,0),48);
});
