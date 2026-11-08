const CHUNK_TARGET_CHARS = 700;
const GAP_MARKER = '\n[…]\n';

const STOPWORDS = new Set([
  'the', 'and', 'for', 'are', 'was', 'what', 'which', 'who', 'how', 'why', 'when', 'where', 'does', 'did', 'can',
  'could', 'should', 'would', 'will', 'with', 'from', 'this', 'that', 'these', 'those', 'there', 'their', 'about',
  'into', 'your', 'you', 'have', 'has', 'had', 'its', 'not', 'but', 'all', 'any', 'tell', 'give', 'show', 'please',
  'my', 'me', 'our', 'out', 'get', 'got', 'is', 'in', 'on', 'of', 'to', 'it', 'be', 'do', 'an', 'or', 'as', 'at',
  'attached', 'attachment', 'attach', 'file', 'document', 'doc', 'pdf', 'docx', 'txt', 'uploaded', 'upload',
  'summarise', 'summarize', 'summary', 'explain', 'read', 'check', 'review', 'see', 'look', 'based',
]);

export function queryTerms(query: string): string[] {
  const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return [...new Set(words.filter(w => w.length >= 3 && !STOPWORDS.has(w)))];
}

/** Splits text into roughly CHUNK_TARGET_CHARS pieces on paragraph, then line boundaries. */
function chunkText(text: string): string[] {
  const chunks: string[] = [];
  let current = '';
  const push = () => { if (current.trim()) chunks.push(current.trim()); current = ''; };
  for (const line of text.split('\n')) {
    if (line.length > CHUNK_TARGET_CHARS) {
      push();
      for (let i = 0; i < line.length; i += CHUNK_TARGET_CHARS) chunks.push(line.slice(i, i + CHUNK_TARGET_CHARS));
      continue;
    }
    if (current.length + line.length + 1 > CHUNK_TARGET_CHARS) push();
    current += (current ? '\n' : '') + line;
  }
  push();
  return chunks;
}

/**
 * Picks what the model sees of a long attachment. The opening chunk is
 * always kept, since it usually holds the title, name and context. The rest
 * of the budget goes to the chunks that share the most words with the
 * question, kept in document order with a "[…]" marker where text was
 * skipped. The text is never rewritten, only selected.
 */
export function selectAttachmentExcerpt(text: string, query: string, maxChars: number): { excerpt: string; partial: boolean } {
  if (text.length <= maxChars) return { excerpt: text, partial: false };

  const chunks = chunkText(text);
  const terms = queryTerms(query);
  const scored = chunks.map((chunk, index) => {
    const lower = chunk.toLowerCase();
    return { index, score: terms.reduce((n, t) => n + (lower.includes(t) ? 1 : 0), 0) };
  });

  const chosen = new Set<number>([0]);
  let used = chunks[0].length;
  const byRelevance = scored.slice(1).sort((a, b) => b.score - a.score || a.index - b.index);
  for (const { index } of byRelevance) {
    const cost = chunks[index].length + GAP_MARKER.length;
    if (used + cost > maxChars) continue;
    chosen.add(index);
    used += cost;
  }

  const ordered = [...chosen].sort((a, b) => a - b);
  let excerpt = '';
  ordered.forEach((idx, i) => {
    if (i > 0) excerpt += ordered[i - 1] === idx - 1 ? '\n' : GAP_MARKER;
    excerpt += chunks[idx];
  });
  if (ordered[ordered.length - 1] !== chunks.length - 1) excerpt += GAP_MARKER.trimEnd();
  return { excerpt: excerpt.slice(0, maxChars + GAP_MARKER.length), partial: true };
}
