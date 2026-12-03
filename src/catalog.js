// All venues, items, identifying details and references are fictional.
export const items = [
  { kind: 'pack', color: 'blue', outside: 'fox', privateMark: 'crane', reference: '4826' },
  { kind: 'pack', color: 'blue', outside: 'leaf', privateMark: 'ribbon', reference: '7315' },
  { kind: 'flask', color: 'green', outside: 'loop', privateMark: 'dots', reference: '2954' }
];

export const phrases = {
  color: {
    blue: ['blue', 'navy', '藍', '蓝', '靛青'],
    green: ['green', '綠', '绿'],
    red: ['red', '紅', '红'],
    black: ['black', '黑'],
    yellow: ['yellow', '黃', '黄'],
    white: ['white', '白']
  },
  outside: {
    fox: ['fox', '狐狸'],
    leaf: ['leaf', 'leaves', '葉子', '樹葉', '叶子', '树叶', '葉片'],
    loop: ['silicone loop', 'rubber loop', 'rubber strap', '矽膠環', '橡膠環', '硅胶环', '提環']
  },
  privateMark: {
    crane: ['paper crane', 'origami crane', 'folded crane', '紙鶴', '纸鹤', '千羽鶴'],
    ribbon: ['striped ribbon', 'stripy ribbon', '條紋緞帶', '條紋絲帶', '条纹缎带', '條紋帶'],
    dots: ['three dots', '3 dots', '三個點', '三點', '三个点']
  }
};
