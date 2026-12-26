import React from 'react';

// Small, dependency-free markdown renderer for chat messages — bold,
// italic, inline code, fenced code blocks, links, and lists — plus, when a
// caller opts in with `{ extended: true }`, ATX headings and GFM pipe tables
// (opt-in so existing callers render exactly as before). Deliberately
// not pulling in react-markdown's remark/rehype tree for what's a modest
// formatting need. Builds real React elements (never dangerouslySetInnerHTML),
// so all text content is auto-escaped by React — safe against HTML/script
// injection from a model response or a retrieved document chunk.

let keySeed = 0;
const nextKey = () => `md-${keySeed++}`;

function renderInline(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Order matters: code spans first (so ** inside `code` isn't parsed as bold), then links, bold, italic (*...* or _..._).
  const tokenRe = /(`[^`]+`)|(\[[^\]]+\]\([^)]+\))|(\*\*[^*]+\*\*)|(\*[^*]+\*)|((?<![\w])_[^_\n]+_(?![\w]))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) nodes.push(text.slice(lastIndex, match.index));

    const [full, code, link, bold, italic, underItalic] = match;
    if (code) {
      nodes.push(<code key={nextKey()} className="chat-inline-code">{code.slice(1, -1)}</code>);
    } else if (link) {
      const linkMatch = /\[([^\]]+)\]\(([^)]+)\)/.exec(link);
      if (linkMatch) {
        nodes.push(
          <a key={nextKey()} href={linkMatch[2]} target="_blank" rel="noopener noreferrer">
            {linkMatch[1]}
          </a>,
        );
      }
    } else if (bold) {
      nodes.push(<strong key={nextKey()}>{bold.slice(2, -2)}</strong>);
    } else if (italic || underItalic) {
      nodes.push(<em key={nextKey()}>{(italic ?? underItalic).slice(1, -1)}</em>);
    }
    lastIndex = match.index + full.length;
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

interface Block {
  type: 'code' | 'ul' | 'ol' | 'p' | 'heading' | 'table' | 'blockquote';
  content: string | string[];
  lang?: string;
  level?: number;
  rows?: string[][];
}

export interface RenderMarkdownOptions {
  /** Also parse `#` headings and GFM pipe tables. Off by default. */
  extended?: boolean;
}

const HEADING_RE = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/;
const TABLE_SEPARATOR_RE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

function splitTableRow(line: string): string[] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => cell.trim());
}

function isTableStart(lines: string[], i: number): boolean {
  return lines[i].includes('|') && i + 1 < lines.length && TABLE_SEPARATOR_RE.test(lines[i + 1]) && lines[i + 1].includes('-');
}

function parseBlocks(markdown: string, extended = false): Block[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing fence
      blocks.push({ type: 'code', content: codeLines.join('\n'), lang });
      continue;
    }

    if (extended && HEADING_RE.test(line)) {
      const [, hashes, text] = line.match(HEADING_RE) as RegExpMatchArray;
      blocks.push({ type: 'heading', content: text, level: hashes.length });
      i++;
      continue;
    }

    if (extended && isTableStart(lines, i)) {
      const header = splitTableRow(line);
      const rows: string[][] = [];
      i += 2; // header + separator
      while (i < lines.length && lines[i].trim() !== '' && lines[i].includes('|')) {
        const cells = splitTableRow(lines[i]);
        rows.push(header.map((_, c) => cells[c] ?? ''));
        i++;
      }
      blocks.push({ type: 'table', content: header, rows });
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ''));
        i++;
      }
      blocks.push({ type: 'ul', content: items });
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
        i++;
      }
      blocks.push({ type: 'ol', content: items });
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      blocks.push({ type: 'blockquote', content: quoteLines.join('\n') });
      continue;
    }

    if (line.trim() === '') {
      i++;
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length && lines[i].trim() !== '' && !/^\s*[-*]\s+/.test(lines[i]) && !/^\s*\d+\.\s+/.test(lines[i]) && !/^\s*>\s?/.test(lines[i]) && !lines[i].trim().startsWith('```')
      && !(extended && (HEADING_RE.test(lines[i]) || isTableStart(lines, i)))
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    blocks.push({ type: 'p', content: paraLines.join('\n') });
  }

  return blocks;
}

export function renderMarkdown(markdown: string, options: RenderMarkdownOptions = {}): React.ReactNode {
  const blocks = parseBlocks(markdown || '', options.extended === true);

  return (
    <>
      {blocks.map(block => {
        if (block.type === 'code') {
          return (
            <pre key={nextKey()} className="chat-code-block">
              <code>{block.content as string}</code>
            </pre>
          );
        }
        if (block.type === 'heading') {
          const Tag = (block.level ?? 3) <= 2 ? 'h3' : 'h4';
          return <Tag key={nextKey()} className="chat-md-heading">{renderInline(block.content as string)}</Tag>;
        }
        if (block.type === 'table') {
          return (
            <div key={nextKey()} className="chat-md-table-wrap" role="region" aria-label="Table" tabIndex={0}>
              <table className="chat-md-table">
                <thead>
                  <tr>{(block.content as string[]).map(cell => <th key={nextKey()} scope="col">{renderInline(cell)}</th>)}</tr>
                </thead>
                <tbody>
                  {(block.rows ?? []).map(row => (
                    <tr key={nextKey()}>{row.map(cell => <td key={nextKey()}>{renderInline(cell)}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (block.type === 'ul') {
          return (
            <ul key={nextKey()}>
              {(block.content as string[]).map(item => <li key={nextKey()}>{renderInline(item)}</li>)}
            </ul>
          );
        }
        if (block.type === 'ol') {
          return (
            <ol key={nextKey()}>
              {(block.content as string[]).map(item => <li key={nextKey()}>{renderInline(item)}</li>)}
            </ol>
          );
        }
        if (block.type === 'blockquote') {
          const lines = (block.content as string).split('\n');
          return (
            <blockquote key={nextKey()} style={{ margin: '6px 0', padding: '6px 12px', borderLeft: '3px solid var(--border-color)', color: 'var(--text-secondary)' }}>
              {lines.map((ln, idx) => (
                <React.Fragment key={nextKey()}>
                  {renderInline(ln)}
                  {idx < lines.length - 1 && <br />}
                </React.Fragment>
              ))}
            </blockquote>
          );
        }
        const text = block.content as string;
        const withBreaks = text.split('\n');
        return (
          <p key={nextKey()}>
            {withBreaks.map((ln, idx) => (
              <React.Fragment key={nextKey()}>
                {renderInline(ln)}
                {idx < withBreaks.length - 1 && <br />}
              </React.Fragment>
            ))}
          </p>
        );
      })}
    </>
  );
}
