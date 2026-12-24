import { items, phrases } from './catalog.js';
import { classify } from './model.js';
import { correction } from './correction.js';
import { privateProof, privateInDescription } from './private-proof.js';
import { deskRequest, spokenClue } from './readback.js';

const lines = {
  welcome: ['Harbor Hall lost and found. This is a fictional demo. What did you lose, and what color was it?',
    '這裡是港灣會館失物招領，這是虛構示範。您遺失了什麼？還記得顏色嗎？'],
  kind: ['What kind of item did you lose?', '請問遺失的是哪一類物品？'],
  color: ['What color was it?', '物品是什麼顏色？'],
  outside: ['What would I see on the outside that makes yours recognizable?', '外觀上有什麼特徵，可以辨認是您的物品？'],
  inside: ['What small object did you leave in the inside pocket?', '您在內袋裡放了什麼小東西？'],
  base: ['What marking would I find under the base?', '底部有什麼特別的記號？'],
  correction: ['Which detail should I change? Please name the detail and give the corrected answer.', '您想更正哪一項？請說出是哪個特徵，以及正確的描述。'],
  updated: ["I've updated that detail. ", '那項資料已更正。'],
  unclear: ['I missed that detail. ', '這個特徵我沒聽清楚。'],
  retryInside: ['I missed the pocket detail. In your own words, what was the object and what did it look like? You can also ask for the information desk.',
    '內袋的線索我沒聽清楚。可以換個說法，描述裡面的東西和它的樣子嗎？也可以直接說要去服務台。'],
  retryBase: ['I missed the base detail. In your own words, what did the mark on the base look like? You can also ask for the information desk.',
    '底部的記號我沒聽清楚。可以換個說法，描述它的樣子嗎？也可以直接說要去服務台。'],
  unmatched: ["I couldn’t verify a match. The information desk by the main entrance can take a lost-item report.",
    '我無法核對到符合的失物。請到大門旁的服務台登記遺失資料。'],
  staff: ['The staff at the information desk by the main entrance can take over from here. You can also say “start over”.', '請到大門旁的服務台，由現場人員協助您。也可以說「重新開始」。'],
  locked: ['I can’t check any more private details on this call. The information desk by the main entrance can take a lost-item report.',
    '這通電話無法再核對私人特徵。請到大門旁的服務台登記遺失資料。'],
  goodbye: ['Thank you for calling. Goodbye.', '感謝來電，再見。'],
  silent: ['I can’t hear anyone, so I’ll end the call. The information desk by the main entrance can still help. Goodbye.',
    '我沒有聽到聲音，先結束通話。需要協助請到大門旁的服務台，再見。'],
  closed: ['You can say “start over” to look for another item.', '查詢其他物品，請說「重新開始」。']
};

function extract(text, dictionary) {
  return Object.entries(dictionary).filter(([, aliases]) => aliases.some(alias =>
    /[a-z]/.test(alias) ? new RegExp('\\b' + alias + '\\b', 'i').test(text) : text.includes(alias)
  )).map(([value]) => value);
}

// A patch or a keepsake can have a different color from the item itself.
const colorWords = Object.values(phrases.color).flat();
const details = [...Object.values(phrases.outside).flat(), ...Object.values(phrases.privateMark).flat()];
const english = values => values.filter(value => /^[a-z]/.test(value)).join('|');
const chinese = values => values.filter(value => !/^[a-z]/.test(value)).join('|');
const detailColorEn = new RegExp(`\\b(?:${english(colorWords)})\\s+(?=(?:${english(details)})\\b)`, 'gi');
const detailColorZh = new RegExp(`(?:${chinese(colorWords)})(?:色)?(?:的)?(?=(?:${chinese(details)}))`, 'g');

const repeatEnglish = /^(?:(?:can|could|would) you )?(?:please )?(?:repeat(?: (?:that|it|the (?:pickup )?(?:code|number|reference)))?|say (?:it|that) again|one more time)(?: please)?$/;
const repeatMandarin = /^(?:可以|可不可以|能不能|麻煩|請)?(?:再說一次|再講一次|重複|repeat)(?:一次)?(?:取件編號|編號)?(?:嗎)?$/;
export function isRepeatRequest(raw) {
  const words = raw.normalize('NFKC').toLowerCase().replace(/[,.!?，。！？、]/g,' ').trim().replace(/\s+/g,' ');
  return repeatEnglish.test(words) || repeatMandarin.test(words.replaceAll(' ',''));
}
const restart = /^(?:(?:please )?(?:start over|start again)|重新開始|重來)[.!?。！？ ]*$/i;
const goodbyeEnglish = /^(?:(?:ok(?:ay)?|no|great|all right|alright) )*(?:(?:thank you|thanks)(?: (?:so|very) much| a lot)? ?)?(?:(?:that's|that is) (?:all|it|everything) ?)?(?:thank you|thanks|bye|bye bye|goodbye|good bye|have a (?:good|nice) (?:day|night|evening))?$/;
const goodbyeMandarin = /^(?:好的?|沒有了|沒事了|不用了)*(?:謝謝(?:您|你)?|感謝)?(?:再見|拜拜|掰掰|就這樣)$/;
export function isGoodbye(raw) {
  const words = raw.normalize('NFKC').toLowerCase().replaceAll('’',"'").replace(/[,.!?，。！？、]/g,' ').trim().replace(/\s+/g,' ');
  return (goodbyeEnglish.test(words) && /bye|that's|that is|have a/.test(words)) || goodbyeMandarin.test(words.replaceAll(' ',''));
}
const person = /\b(?:speak|talk|connect me|transfer me)(?: (?:to|with))? (?:a |an |the |some)?(?:real |live )?(?:person|human|someone|somebody|one|body|agent|operator|representative|staff(?: member)?)\b|真人|(?:找|轉|跟)(?:接)?(?:客服|人員|專人)/;
// Doubt about the call, or about the day, is not doubt about the item.
const callDoubt = /^(?:(?:um+|uh+|hi|hello)[, ]+)*i(?:'m| am) not sure (?:who|where|how|if this is|whether this is)\b[^,.]*[,.]? ?(?:but )/;
const when = "(?:yesterday|today|last night|this morning|this afternoon|the day before|(?:on )?(?:mon|tues|wednes|thurs|fri|satur|sun)day)";
const dayDoubt = new RegExp(`,?\\s*(?:(?:either|maybe|probably) )?${when} or (?:maybe )?${when}`,'g');
const privateLimit = 3;
const uncertain = /\b(?:not|no|nope|without|maybe|might|could be|probably|guess|possibly|either|unsure|or|never|cannot)\b|n['’]t\b|不是|沒有|沒放|不確定|不記得|可能|也許|或|並非|好像是|應該是/i;

export class Call {
  constructor(locale = 'en') {
    this.zh = locale === 'zh';
    this.privateMisses = 0; // Survives “start over”: guesses are limited per call.
    this.ended = false;
    this.reset();
  }
  reset() {
    this.facts = {};
    this.spoken = {};
    this.reference = null;
    this.repair = null;
    this.closed = false;
    this.misses = 0;
    this.privateRetry = false;
    this.privateReferral = false;
    return this.say(this.line('welcome'));
  }
  line(name) { return lines[name][this.zh ? 1 : 0]; }
  pickup() {
    const digits = [...this.reference].join(this.zh ? '、' : ', ');
    return this.zh ? `取件編號，${digits}。請到東門旁的二號櫃檯。` :
      `Pickup reference: ${digits}. Go to desk two beside the east entrance.`;
  }
  switchLanguage(zh) {
    this.zh = zh;
    if (this.reference) {
      this.say(this.pickup());
      return zh ? '需要重聽，請按零。' : 'Press zero to hear that again.';
    }
    return this.say(this.line(this.closed ? 'unmatched' : this.privateRetry ? this.retryQuestion() : this.question()));
  }
  say(text) { this.lastReply = text; return text; }
  farewell(silent = false) { return this.line(silent ? 'silent' : 'goodbye'); }
  stillThere() {
    if (this.reference) return this.zh ? '需要重聽，請按零。' : 'Press zero to hear that again.';
    return (this.zh ? '您還在嗎？' : 'Are you still there? ') + this.lastReply;
  }
  // Ask a model only about public clues, and only when the desk's own words found nothing.
  wantsClues(raw) {
    const text = raw.normalize('NFKC').toLowerCase().trim();
    if (this.closed || this.repair || !['kind','color','outside'].includes(this.question())) return false;
    if (restart.test(text) || deskRequest(text) || isRepeatRequest(text) || person.test(text) || uncertain.test(text)) return false;
    return !classify(text) && !['color','outside'].some(slot => extract(text, phrases[slot]).length);
  }
  respondToRequest(intent, awaitingModel=false) {
    if (intent==='number' && this.reference) return this.say(this.pickup());
    if (intent==='desk') {
      if (this.reference && this.lastReply===this.pickup()) {
        return this.say(this.zh?'剛才是取件指引。若要聽編號，請說「重複編號」。':'I gave the pickup instructions. To hear the number, say “repeat the pickup number”.');
      }
      return this.lastReply;
    }
    const resume=this.closed ? (this.reference ? (this.zh?'核對已完成。':'Verification is complete.') : this.line('unmatched'))
      : awaitingModel ? (this.zh?'我正在處理您剛才的描述。':'I’m still checking your last description.')
      : this.line(this.privateRetry ? this.retryQuestion() : this.question());
    if (intent==='number') return this.say((this.zh?'目前還沒有取件編號。':'There is no pickup reference yet. ')+resume);
    const clues=['kind','color','outside'].flatMap(key=>{
      const clue=this.spoken[key];
      return this.repair!=='correction' && clue && this.facts[key]===clue.value ? [clue.pair[this.zh?1:0]] : [];
    });
    const heard=clues.length ? (this.zh?'我聽到的是'+clues.join('、')+'。':'I heard '+clues.join(', ')+'. ')
      : (this.zh?'目前沒有可以確認的公開描述。':'I have no confirmed public details to read back yet. ');
    return this.say(heard+resume);
  }
  question() {
    if (this.repair) return this.repair === 'privateMark' ? (this.facts.kind === 'flask' ? 'base' : 'inside') : this.repair;
    if (!this.facts.kind) return 'kind';
    if (!this.facts.color) return 'color';
    if (!this.facts.outside) return 'outside';
    return this.facts.kind === 'flask' ? 'base' : 'inside';
  }
  noMatch() {
    this.repair = null;
    this.closed = true;
    return this.say(this.line('unmatched'));
  }
  retryQuestion() { return this.facts.kind === 'flask' ? 'retryBase' : 'retryInside'; }
  referPrivate() {
    this.privateMisses++;
    this.privateRetry = false;
    this.privateReferral = true;
    return this.noMatch();
  }
  clarify() {
    if (!this.repair && ['inside','base'].includes(this.question())) {
      if (++this.privateMisses >= privateLimit) return this.referPrivate();
      this.privateRetry = true;
      return this.say(this.line(this.retryQuestion()));
    }
    if (++this.misses >= 2) return this.noMatch();
    return this.say(this.line('unclear') + this.line(this.question()));
  }
  hear(raw, suggestedKind = null) {
    const text = raw.normalize('NFKC').toLowerCase().trim().replaceAll('’',"'").replace(callDoubt,'').replace(dayDoubt,'');
    const suggested = typeof suggestedKind === 'string' ? { kind: suggestedKind } : suggestedKind ?? {};
    if (person.test(text)) return this.say(this.line('staff'));
    if (this.privateMisses >= privateLimit) return this.say(this.line('locked'));
    if (restart.test(text)) return this.reset();
    const intent=deskRequest(text);
    if (intent) return this.respondToRequest(intent);
    if (isRepeatRequest(text)) return this.lastReply;
    if (this.privateReferral) return this.say(this.line('unmatched'));
    const atPrivate = !this.closed && !this.repair && ['inside','base'].includes(this.question());
    if (atPrivate && /^(?:(?:i(?:'d like| want) to (?:go to|speak to) (?:the )?)?(?:information desk|staff)(?: please)?|(?:我想|我要|請帶我)?(?:去|到)?服務台(?:登記)?)[.!?。！？]*$/.test(text)) return this.referPrivate();
    const change = correction(text,this.repair);
    if (this.privateRetry) {
      this.privateRetry = false;
      // An explicit public correction still belongs to the caller. A repeat
      // of the same public clue cannot buy another private attempt.
      if (!change?.value || change.slot==='privateMark' || this.facts[change.slot]===change.value) {
        const mark=privateProof(text);
        return mark ? this.applyFacts({privateMark:mark}) : this.referPrivate();
      }
    }
    if (change && !(this.closed && !this.reference && this.facts.privateMark)) {
      // A changed claim invalidates the old reference and all private proof.
      const priorRepair = this.repair;
      this.closed = false;
      this.reference = null;
      delete this.facts.privateMark;
      if (!change.value) {
        if (change.slot === 'kind') this.facts = {};
        else if (change.slot) delete this.facts[change.slot];
        this.repair = change.slot ?? 'correction';
        if (priorRepair && ++this.misses >= 2) return this.noMatch();
        return this.say(this.line(this.question()));
      }
      this.repair = null;
      if (change.slot === 'kind' && this.facts.kind !== change.value) this.facts = {};
      const next = this.applyFacts({[change.slot]:change.value},change.source);
      return this.closed ? next : this.say(this.line('updated') + next);
    }
    if (this.closed) return this.line('closed');
    if (uncertain.test(text)) {
      if (atPrivate) return this.clarify();
      // A correction may retract evidence from an earlier turn.
      this.facts = {};
      return this.clarify();
    }
    const kind = classify(text) ?? suggested.kind;
    if (kind === 'other') return this.noMatch();
    if (kind && this.facts.kind && this.facts.kind !== kind) this.facts = {};
    const update = kind ? { kind } : {};
    const mark = privateProof(text);
    if (atPrivate && mark) return this.applyFacts({privateMark:mark});
    for (const [slot, dictionary] of Object.entries(phrases)) {
      const evidence = slot === 'color' ? text.replace(detailColorEn, '').replace(detailColorZh, '') : text;
      let values = extract(evidence, dictionary);
      if (slot === 'privateMark' && values.length) {
        const proof = mark ?? (atPrivate ? null : privateInDescription(text));
        if (!proof) delete this.facts.privateMark;
        values = proof ? [proof] : [];
      }
      if (values.length > 1) { this.facts = {}; return this.clarify(); }
      if (values.length) update[slot] = values[0];
    }
    for (const slot of ['color','outside']) {
      if (!atPrivate && !update[slot] && !this.facts[slot] && suggested[slot]) update[slot] = suggested[slot];
    }
    if (!Object.keys(update).length) return this.clarify();
    if (atPrivate && Object.entries(update).every(([key,value])=>this.facts[key]===value)) return this.clarify();
    const publicScope = /\b(?:backpack|bag|bottle|flask|outside|exterior|patch|item colou?r)\b|背包|水壺|保溫杯|外面|外觀|布章|物品顏色/i;
    return this.applyFacts(update,!atPrivate || publicScope.test(text) ? text : '');
  }
  applyFacts(update,text='') {
    // Replacing an identifying feature requires the private detail again.
    if (['color','outside'].some(key => update[key] && this.facts[key] && update[key] !== this.facts[key])) {
      delete this.facts.privateMark;
    }
    Object.assign(this.facts, update);
    for (const key of ['kind','color','outside']) {
      if (!update[key]) continue;
      const evidence=key==='color'?text.replace(detailColorEn,'').replace(detailColorZh,''):text;
      this.spoken[key]=spokenClue(key,update[key],evidence);
    }
    const candidates = items.filter(item =>
      Object.entries(this.facts).every(([key, value]) => item[key] === value));
    if (!candidates.length) return update.privateMark ? this.referPrivate() : this.noMatch();
    this.misses = 0;
    if (candidates.length === 1 && ['kind', 'color', 'outside', 'privateMark'].every(key => this.facts[key])) {
      this.closed = true;
      this.reference = candidates[0].reference;
      return this.say(this.pickup());
    }
    return this.say(this.line(this.question()));
  }
}
