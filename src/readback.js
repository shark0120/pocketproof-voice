import {kinds} from './correction.js';
import {phrases} from './catalog.js';

function words(raw) {
  return raw.normalize('NFKC').toLowerCase().replace(/[，。！？、,.!?]/g,' ').replace(/\s+/g,' ').trim();
}
const enRequest=/^(?:(?:can|could|would) you )?(?:please )?(?:(?:read back|repeat|recap|summarize|confirm|check) (?:my (?:item )?description|the (?:details|description) i (?:gave|told) you)|(?:which|what) (?:details|features|clues) did you (?:hear|get|receive) from me|what did (?:i (?:just )?(?:say|tell you)|you hear me say))(?: please)?(?:$| and )/;
const zhRequest=/^(?:(?:可以|能不能|請|麻煩)(?:跟我|幫我)?|跟我)?(?:核對|確認|複述|重述|重複|重念)(?:一下|一次)?我(?:剛才|剛剛)?(?:說的|的)(?:描述|特徵|線索)(?:嗎)?$|^(?:你|您)(?:剛才|剛剛)?聽到我說(?:了)?(?:哪些特徵|哪些線索|什麼)$|^我(?:剛才|剛剛)說了什麼$/;
const codeEn=/^(?:(?:can|could|would) you )?(?:please )?(?:repeat|read back|say) (?:the |my )?(?:pickup )?(?:number|code|reference)(?: again)?(?: please)?$/;
const codeZh=/^(?:可以|請|麻煩)?(?:重複|重念|再說|再唸|再念)(?:一次)?(?:取件)?編號(?:嗎)?$/;
export function deskRequest(raw) {
  const en=words(raw.split(/[?？]/,1)[0]);
  const zh=en.replaceAll(' ','').replaceAll('刚','剛').replaceAll('听','聽').replaceAll('说','說')
    .replaceAll('么','麼').replaceAll('吗','嗎').replaceAll('对','對').replaceAll('线','線').replaceAll('征','徵')
    .replaceAll('认','認').replaceAll('复','複').replaceAll('请','請').replaceAll('帮','幫');
  if (enRequest.test(en) || zhRequest.test(zh)) return 'description';
  if (codeEn.test(en) || codeZh.test(zh)) return 'number';
  if (/^what did you (?:just )?say$/.test(en) || /^(?:你|您)(?:剛才|剛剛)說了什麼$/.test(zh)) return 'desk';
  return null;
}

const labels={
  pack:['a backpack','背包'],flask:['a bottle','瓶子'],
  blue:['blue','藍色'],green:['green','綠色'],red:['red','紅色'],black:['black','黑色'],yellow:['yellow','黃色'],white:['white','白色'],
  leaf:['a leaf','葉子'],fox:['a fox','狐狸'],loop:['a loop','環']
};
function mentioned(text,alias) {
  return /^[a-z]/.test(alias) ? new RegExp('\\b'+alias+'\\b').test(text) : text.includes(alias);
}
// Only explicitly named public values can be spoken. Keep bilingual labels,
// never caller free text, model output, catalog rows or private answers.
export function spokenClue(slot,value,source) {
  if (!['kind','color','outside'].includes(slot) || !labels[value]) return null;
  const text=source.split(/\b(?:pocket|private (?:detail|mark)|under the base)\b|口袋|[內内]袋|[裡裏里]面|底部/iu)[0];
  const aliases=slot==='kind'?kinds[value]:phrases[slot][value];
  if (!aliases?.some(a=>mentioned(text,a))) return null;
  let pair=labels[value];
  if (value==='blue' && /\bnavy\b/.test(text)) pair=['navy blue','海軍藍'];
  if (value==='blue' && /深[藍蓝]/.test(text)) pair=['dark blue','深藍色'];
  if (value==='leaf' && /\b(?:leaf|leaves) patch\b|(?:葉子|叶子|樹葉|树叶|葉片)(?:的)?布章/.test(text)) pair=['a leaf patch','葉子布章'];
  if (value==='fox' && /\bfox patch\b|狐狸(?:的)?布章/.test(text)) pair=['a fox patch','狐狸布章'];
  if (value==='pack' && /school bag|book bag|[書书]包/.test(text)) pair=['a school bag','書包'];
  if (value==='flask' && /thermos|insulated bottle|保[溫温]杯/.test(text)) pair=['an insulated container','保溫容器'];
  else if (value==='flask' && /\bflask\b/.test(text)) pair=['a flask','壺'];
  // Several shapes and materials share one lookup value.
  if (value==='loop' && /rubber strap/.test(text)) pair=['a rubber strap','橡膠提帶'];
  if (value==='loop' && /rubber loop|橡膠環/.test(text)) pair=['a rubber loop','橡膠環'];
  if (value==='loop' && /silicone loop|矽膠環|硅胶环/.test(text)) pair=['a silicone loop','矽膠環'];
  return {value,pair};
}
