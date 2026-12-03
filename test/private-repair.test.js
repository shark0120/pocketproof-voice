import assert from 'node:assert/strict';
import test from 'node:test';
import {Call} from '../src/dialogue.js';

for (const locale of ['en','zh']) {
  const zh=locale==='zh';
  const publicFacts=zh?'藍色背包，上面有樹葉。':'a blue backpack with a leaf patch';
  const picture=zh?'條紋緞帶的照片。':'A photograph of a striped ribbon.';
  const equivalent=zh?'絲帶上有條紋。':'A ribbon with stripes.';
  test(locale+' hears one neutral rephrase request; a picture cannot prove pocket contents',()=>{
    const c=new Call(locale);
    c.hear(publicFacts);
    const retry=c.hear(picture);
    assert.equal(c.reference,null);
    assert.match(retry,zh?/換個說法/:/own words/);
    assert.doesNotMatch(retry,/ribbon|stripes|crane|緞帶|絲帶|條紋|紙鶴/);
    assert.equal(c.hear('repeat'),retry);
    c.switchLanguage(!zh);
    assert.match(c.lastReply,!zh?/換個說法/:/own words/);
    c.hear(equivalent);
    assert.equal(c.reference,'7315');
  });
  test(locale+' sends unresolved and incompatible private answers to a named desk',()=>{
    for(const second of [picture,zh?'像是條紋斷帶。':'The stripe was on the wrapping.',zh?'紙鶴':'a folded crane']){
      const c=new Call(locale);c.hear(publicFacts);c.hear('hmm something');
      const response=c.hear(second);
      assert.match(response,zh?/大門旁的服務台登記/:/information desk by the main entrance.*report/);
      assert.equal(c.reference,null);
      c.hear(zh?'我說錯了，是條紋緞帶':'I was wrong, it was a striped ribbon');
      c.hear(equivalent);
      assert.equal(c.reference,null);
    }
  });
  test(locale+' can ask for the desk on the first private question',()=>{
    const c=new Call(locale);c.hear(publicFacts);
    c.hear(zh?'我想去服務台登記。':"I'd like to go to the information desk.");
    assert.equal(c.privateReferral,true);
  });
}
test('Rejecting a nonliteral private mention invalidates early proof',()=>{
  const c=new Call();c.hear('a blue backpack with a paper crane');
  c.hear('Fox patch and a photo of a striped ribbon');
  assert.equal(c.reference,null);
  assert.equal(c.facts.privateMark,undefined);
});
test('Flask uses a base-specific retry and still checks the marking',()=>{
  const c=new Call();c.hear('green flask with a silicone loop');
  assert.match(c.hear('I saw some marks'),/mark on the base/);
  c.hear('three dots');assert.equal(c.reference,'2954');
});
