// Text-to-speech helpers for AI Counsellor responses, built on the browser's
// own Web Speech API (window.speechSynthesis) — no dependency, no network call.

/** Turns a markdown answer into plain prose suitable for reading aloud. */
export function toSpeechText(markdown: string): string {
  return (markdown || '')
    .replace(/```[\s\S]*?```/g, ' ')                 // code blocks aren't worth reading out
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s*\[S\d+\]/g, '')                     // citation tags like [S3]
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')          // [label](url) -> label
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')               // heading markers
    .replace(/^\s*\|?\s*:?-{3,}[\s|:-]*$/gm, '')      // table separator rows
    .replace(/\s*\|\s*/g, ', ')                       // table cell boundaries
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/^\s*(?:[-*]|\d+\.)\s+/gm, '')           // list markers
    .replace(/^,\s*|,\s*$/gm, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/**
 * Splits text into utterance-sized pieces. Some Chrome voices silently stop
 * after ~15 seconds of a single long utterance, so long answers are queued as
 * several shorter ones.
 */
export function chunkForSpeech(text: string, maxLength = 220): string[] {
  const pieces = text.split(/(?<=[.!?;:])\s+|\n+/).map(p => p.trim()).filter(Boolean);
  const chunks: string[] = [];
  let current = '';
  for (const piece of pieces) {
    if (current && (current + ' ' + piece).length > maxLength) {
      chunks.push(current);
      current = piece;
    } else {
      current = current ? `${current} ${piece}` : piece;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined'
    && 'speechSynthesis' in window
    && typeof window.SpeechSynthesisUtterance === 'function';
}
