// ConversationRelay supplies transcripts and arrival times, not raw audio or noise levels.
const minimum = 1200;
const openingGrace = 1800;
const maximum = 3200;
const noiseTags = /\[(?:background noise|noise|static|silence|music|cough)\]|\((?:background noise|noise|static|silence|背景音|雜音|噪音|咳嗽)\)|【(?:背景音|雜音|噪音|咳嗽)】/gi;
export function isTranscriptNoise(text) {
  const normalized = text.normalize('NFKC').trim();
  if (!normalized) return false;
  const words = normalized.replace(noiseTags,' ').replace(/[\p{P}\p{S}]+/gu,' ').trim().toLowerCase();
  if (!words) return true;
  return words.length <= 32 && words.split(/\s+/).every(word =>
    /^(?:u+h+|u+m+|e+rm+|h+mm*|嗯+|呃+|唔+)$/.test(word));
}
export class TurnTiming {
  learnedMs = minimum;
  observeFinal(elapsed) {
    const recent = Number.isFinite(elapsed) ? elapsed + 350 : minimum;
    this.learnedMs = Math.round(Math.min(maximum,Math.max(minimum, recent, this.learnedMs * .85)));
  }
  delay(noiseEvents, firstGreeting = false) {
    const adaptive = this.learnedMs + Math.min(8,noiseEvents)*250;
    return Math.min(maximum,Math.max(firstGreeting ? openingGrace : minimum, adaptive));
  }
}
