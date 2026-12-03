import {phrases} from './catalog.js';

// A correction is accepted only when the complete replacement is a single
// recognized value. Unknown qualifiers, alternatives and extra claims need a turn.
export const kinds = {
  pack: ['backpack','rucksack','daypack','school bag','back pack','book bag','背包','書包','後背包','雙肩包'],
  flask: ['thermos','flask','water bottle','insulated bottle','保溫杯','水壺','水瓶']
};
const dictionaries = {kind:kinds,...phrases,
  color:{...phrases.color,blue:[...phrases.color.blue,'navy blue','深藍','深蓝']}};
const names = {
  kind:/\b(?:kind|item type)\b|種類|品類|物品類型/,
  color:/\bcolou?r\b|顏色|颜色/,
  outside:/\b(?:patch|outside|exterior)\b|布章|外觀|外观/,
  privateMark:/\b(?:inside pocket|private (?:mark|detail)|base marking)\b|內袋|底部|私人特徵/
};
const subject = /^(?:(?:the |my |its )?(?:patch|outside|colou?r|item|base marking|inside pocket)(?: was| is)|it(?: was| is|'s)|i mean(?:t)?|(?:顏色|物品|布章|外觀|內袋|底部)(?:應為|是)|其實是|而是|是)\s*/;
const retract = /\b(?:i (?:was wrong|got [^,.!?]* wrong|said (?:that|it) wrong|misspoke|meant)|take that back|scratch that|mistaken)\b|(?:說錯|講錯|記錯|搞錯)(?:了)?|收回/;
const neg = /\bnot\b|\b(?:wasn't|isn't)\b|不是|並非/;
const tentative = /\b(?:maybe|might|could|unsure|uncertain|possibly|probably|either|or|guess|not sure|don't know|cannot remember)\b|不確定|可能|也許|好像|應該|或|不記得/;
const trim = text => text.replace(/^[\s.,!?，。！？、;:]+|[\s.,!?，。！？、;:]+$/g,'');
function namedSlots(text) {
  return Object.keys(names).filter(slot=>names[slot].test(text));
}
function oneValue(clause) {
  const word = trim(clause).replace(subject,'').replace(/^(?:(?:a|an|the) |一個|一只|一隻)/,'');
  for (const [slot,values] of Object.entries(dictionaries)) {
    let value = word;
    if (slot==='outside') value=value.replace(/(?: patch|布章)$/,'');
    if (slot==='color') value=value.replace(/(?:色的?|的)$/,'');
    for (const [key,aliases] of Object.entries(values)) {
      if (aliases.includes(value)) return {slot,value:key,source:word};
    }
  }
}
function mentionedSlots(text) {
  const slots=new Set(namedSlots(text));
  for (const [slot,values] of Object.entries(dictionaries)) {
    if (Object.values(values).flat().some(alias=>/^[a-z]/.test(alias)?
      new RegExp('\\b'+alias+'\\b').test(text):text.includes(alias))) slots.add(slot);
  }
  return [...slots];
}

export function correction(text,pending) {
  text = trim(text.replaceAll('’',"'").replace(/\s+/g,' '));
  const marker = retract.exec(text);
  const negative = neg.test(text);
  if (!marker && !negative && !pending) return null;
  const slots = mentionedSlots(text);
  const target = slots.length===1 ? slots[0] : undefined;
  // A requested field remains the target until answered or explicitly corrected.
  const privateGuess = pending==='correction' && target==='privateMark' && !namedSlots(text).length;
  const fallback = {slot:pending && pending!=='correction' ? pending : privateGuess ? undefined : target};
  if (tentative.test(text)) return fallback;

  let clause=text;
  if (marker) {
    const prefix=trim(text.slice(0,marker.index));
    const tail=trim(text.slice(marker.index+marker[0].length));
    // Never silently drop a conflicting assertion before a retraction.
    if (prefix && !/^(?:actually|sorry|其實|我|我把|(?:我把)?(?:顏色|布章|外觀|內袋|底部)我?)$/.test(prefix)) return fallback;
    clause=trim(tail.replace(/^(?:about (?:the |my )?(?:patch|outside|colou?r|kind|inside pocket|base marking))\b/,''));
  }
  // Parse only a complete positive/negative pair, in either order. The two
  // values must describe the same field. An unmatched negation never affirms.
  let replacement;
  if (neg.test(clause)) {
    const match=neg.exec(clause);
    const before=trim(clause.slice(0,match.index)).replace(/(?:[,;]\s*)?\bit(?: was| is|'s)?$/,'').trim();
    const rest=trim(clause.slice(match.index+match[0].length));
    let rejected, positive;
    if (before) {
      positive=oneValue(before);
      rejected=oneValue(rest);
    } else {
      const parts=rest.split(/\s*[,;.，。；]\s*|\s+(?:but\s+|it(?:'s| is| was)\s+)|(?:而是|是)/).filter(Boolean);
      if (parts.length===2) {
        rejected=oneValue(parts[0]);
        positive=oneValue(trim(parts[1]).replace(/^but /,''));
      }
    }
    if (rejected && positive && rejected.slot===positive.slot && rejected.value!==positive.value) replacement=positive;
  } else replacement=oneValue(clause);

  if (!replacement || slots.length!==1 || replacement.slot!==target) return fallback;
  if (pending && pending!=='correction' && pending!==target) return fallback;
  // Private proof must be spoken affirmatively in response to a fresh challenge.
  if (target==='privateMark' && (marker || negative || pending!=='privateMark')) {
    return pending==='correction' && !namedSlots(text).length ? {slot:undefined} : {slot:target};
  }
  return replacement;
}
