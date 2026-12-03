import assert from 'node:assert/strict';
import test from 'node:test';
import {Call} from '../src/dialogue.js';

for (const [locale,initial,correction,question,privateClue] of [
  ['en','My blue backpack has a fox patch','I was wrong','Which detail','paper crane'],
  ['zh','我的藍色背包有狐狸布章','我說錯了','哪一項','紙鶴']
]) {
  test(locale+' unresolved correction survives repeats, language keys and private guesses',()=>{
    const call=new Call(locale);
    call.hear(initial);
    assert.ok(call.hear(correction).includes(question));
    assert.equal(call.repair,'correction');
    call.switchLanguage(locale!=='zh');
    assert.equal(call.question(),'correction');
    assert.equal(call.hear('repeat'),call.lastReply);
    call.hear(privateClue);
    assert.equal(call.repair,'correction');
    assert.equal(call.reference,null);
  });
}
test('Correcting a public clue after release revokes old proof and the repeat cache',()=>{
  for(const [opening,privateClue,change,correct,code] of [
    ['blue backpack with a fox patch','paper crane','Not a fox, a leaf','striped ribbon','7315'],
    ['藍色背包有狐狸布章','紙鶴','不是狐狸，是葉子','條紋緞帶','7315']
  ]) {
    const call=new Call();
    call.hear(opening); call.hear(privateClue);
    assert.equal(call.reference,'4826');
    call.hear(change);
    assert.equal(call.reference,null);
    assert.equal(call.facts.privateMark,undefined);
    assert.doesNotMatch(call.hear('repeat'),/\d/);
    call.hear(correct);
    assert.equal(call.reference,code);
  }
});
test('Changing item family invalidates the old item description',()=>{
  for(const change of ["It wasn't a backpack, it was a flask.",'不是背包，是保溫杯。']){
    const call=new Call(); call.hear('blue backpack with a fox patch');
    call.hear(change);
    assert.deepEqual(call.facts,{kind:'flask'});
    assert.equal(call.question(),'color');
  }
});
test('Hedges, unknown values and cross-field pairs require clarification',()=>{
  for(const change of ["It's not a leaf, maybe a fox.",'不是葉子，是狐狸或其他布章',
    'Not a leaf, a purple dragon and a fox','不是葉子，是我朋友的狐狸','Not blue, a fox']){
    const call=new Call(); call.hear('blue backpack with a leaf patch'); call.hear(change);
    assert.ok(call.repair);
    call.hear('striped ribbon');
    assert.equal(call.reference,null);
  }
});
test('A corrected private detail needs a separate affirmative answer',()=>{
  for (const [change,answer] of [
    ['Not a paper crane, a striped ribbon.','striped ribbon'],['不是紙鶴，是條紋緞帶','條紋緞帶']
  ]) {
    const call=new Call(); call.hear('blue backpack with a leaf patch'); call.hear(change);
    assert.equal(call.repair,'privateMark');
    assert.equal(call.reference,null);
    call.hear(answer); assert.equal(call.reference,'7315');
  }
});
test('A denied private challenge stays closed during a correction',()=>{
  for (const change of ['I was wrong, it was a paper crane','我說錯了，是紙鶴']){
    const call=new Call(); call.hear('blue backpack with a fox patch'); call.hear('striped ribbon');
    call.hear(change); call.hear('paper crane');
    assert.equal(call.reference,null); assert.equal(call.closed,true);
  }
});
test('A private clue supplied early cannot carry across a public correction',()=>{
  for(const change of ['Not a leaf, a fox.','不是葉子，是狐狸。']) {
    const call=new Call(); call.hear('a blue backpack with a paper crane');
    assert.equal(call.facts.privateMark,'crane');
    call.hear(change);
    assert.deepEqual(call.facts,{kind:'pack',color:'blue',outside:'fox'});
    assert.equal(call.reference,null);
    call.hear('paper crane');
    assert.equal(call.reference,'4826');
  }
});
