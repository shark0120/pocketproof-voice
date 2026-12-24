import {phrases} from './catalog.js';

// Parse the whole answer. A picture, holder or label bearing a recognizable
// private detail is a different object. Similar sounds have no special meaning.
export function privateProof(text) {
  const words=text.replace(/[.!?。！？]+$/u,'').trim()
    .replace(/^(?:(?:um+|uh+|er+|well|so|oh|okay|ok|yes|yeah|like i said|as i said|i said)[,.]?\s+)+/u,'')
    .replace(/^(?:(?:嗯+|呃+|好|對|对|我說過|我说过)[,，]?\s*)+/u,'')
    .replace(/^(?:(?:it|that) (?:was|is)|there (?:was|is)|i (?:left|had|put|kept|keep|have)|it['’]s)\s+/u,'')
    .replace(/^(?:那是|我記得是|我记得是|(?:口袋|內袋|内袋)?[裡裏里]面?[是有]|(?:上面|底部)有)/u,'')
    .replace(/^(?:a |an |the |my |一[條条隻只個个])/u,'')
    .replace(/^(?:(?:small|little|tiny) |小小的|小的)/u,'')
    .replace(/\s+(?:tucked in there|in there|inside(?: it)?|in the (?:inside )?pocket)$/u,'')
    .trim();
  for (const [key,aliases] of Object.entries(phrases.privateMark)) {
    if (aliases.includes(words)) return key;
  }
  if (/^(?:three|3) dots,\s*all in a row$/u.test(words)) return 'dots';
  const ribbon=/^(?:ribbon (?:with stripes(?: on it)?|(?:has|had) stripes)|(?:有[條条][紋纹]的(?:絲帶|丝带|緞帶|缎带)|(?:絲帶|丝带|緞帶|缎带)上有[條条][紋纹]))$/u;
  return ribbon.test(words) ? 'ribbon' : null;
}

export function privateInDescription(text) {
  // Early private evidence needs an explicit public item and a distinct pocket
  // clause, or the simple “blue backpack with a paper crane” construction.
  const clause=text.match(/^(.+)[,，;；]\s*((?:內袋|内袋|口袋|[裡裏里]面).+)$/u);
  if (clause) {
    const publicDescription=/^(?:我的)?(?:藍色|蓝色|綠色|绿色)?(?:後背包|后背包|背包|書包|书包)(?:[,，]\s*(?:上面|外面)?有(?:個|个)?(?:狐狸|樹葉|树叶|葉子|叶子)(?:布章)?)?$/u;
    if (publicDescription.test(clause[1])) return privateProof(clause[2]);
  }
  const withItem=text.match(/^(?:(?:a|an|my|the)\s+)?(?:(?:blue|navy|green)\s+)?(?:backpack|rucksack|flask|bottle)\s+with\s+(.+)$/u);
  return withItem ? privateProof(withItem[1]) : null;
}
