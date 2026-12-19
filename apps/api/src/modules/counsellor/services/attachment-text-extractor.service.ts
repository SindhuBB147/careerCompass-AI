import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import JSZip from 'jszip';
import { DomainException } from '../../../common/filters/domain.exception';
import { AttachmentKind } from '../models/ai-conversation-attachment.model';

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB
// Upper bound on text kept per file (≈ 15–20 pages of dense prose). The
// counsellor only ever sends a query-relevant excerpt of this to the model.
export const MAX_STORED_CHARS = 30_000;
const MAX_PDF_PAGES = 50;
const MAX_DOCX_XML_BYTES = 20 * 1024 * 1024; // zip-bomb guard for word/document.xml
const EXTRACTION_TIMEOUT_MS = 20_000;

export const ALLOWED_ATTACHMENT_EXTENSIONS: Record<AttachmentKind, string> = {
  pdf: '.pdf', docx: '.docx', txt: '.txt',
};
const CANONICAL_MIME: Record<AttachmentKind, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain',
};

export interface ExtractedAttachmentText {
  kind: AttachmentKind;
  mimeType: string;
  text: string;
  pageCount?: number;
  truncated: boolean;
}

function unreadable(message: string): DomainException {
  return new DomainException('ATTACHMENT_UNREADABLE', message, HttpStatus.UNPROCESSABLE_ENTITY);
}

export function unsupportedType(): DomainException {
  return new DomainException(
    'ATTACHMENT_UNSUPPORTED_TYPE',
    'Only PDF, DOCX and TXT files can be attached.',
    HttpStatus.UNSUPPORTED_MEDIA_TYPE,
  );
}

const XML_ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function decodeXmlEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, ent: string) => {
    if (ent[0] === '#') {
      const code = ent[1] === 'x' || ent[1] === 'X' ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return XML_ENTITIES[ent.toLowerCase()] ?? match;
  });
}

/**
 * Converts WordprocessingML (word/document.xml) to plain text. Only text
 * inside <w:t> runs is kept. Deleted revisions (<w:delText>) and field codes
 * (<w:instrText>) are dropped. Paragraphs, line breaks, tabs and table cells
 * become newlines and tabs, so marks tables stay readable.
 */
export function docxXmlToText(xml: string): string {
  let out = '';
  let inText = false;
  const token = /<(\/?)([a-zA-Z0-9:]+)\b[^>]*?(\/?)>|([^<]+)/g;
  for (let m = token.exec(xml); m; m = token.exec(xml)) {
    const [, closing, name, selfClosing, text] = m;
    if (text !== undefined) {
      if (inText) out += decodeXmlEntities(text);
      continue;
    }
    if (name === 'w:t') {
      inText = !closing && !selfClosing;
    } else if (!closing && (name === 'w:tab')) {
      out += '\t';
    } else if (!closing && (name === 'w:br' || name === 'w:cr')) {
      out += '\n';
    } else if (closing && name === 'w:tc') {
      out += '\t';
    } else if (closing && (name === 'w:p' || name === 'w:tr')) {
      out += '\n';
    }
  }
  return out;
}

/** Collapses whitespace, drops control characters, and caps the length. */
export function normalizeExtractedText(raw: string): { text: string; truncated: boolean } {
  const cleaned = raw
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\t{2,}/g, '\t')
    .replace(/ {2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (cleaned.length <= MAX_STORED_CHARS) return { text: cleaned, truncated: false };
  return { text: cleaned.slice(0, MAX_STORED_CHARS).trimEnd(), truncated: true };
}

function decodeText(buffer: Buffer): string {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) return new TextDecoder('utf-16le').decode(buffer.subarray(2));
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) return new TextDecoder('utf-16be').decode(buffer.subarray(2));
  const body = buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf ? buffer.subarray(3) : buffer;
  // A NUL byte in what claims to be a UTF-8/ANSI text file means it's a
  // binary file renamed to .txt.
  if (body.includes(0)) throw unsupportedType();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(body);
  } catch {
    // Legacy ANSI text, which older Windows editors produce.
    return new TextDecoder('windows-1252').decode(body);
  }
}

function withTimeout<T>(work: Promise<T>, onTimeout: () => void): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      onTimeout();
      reject(unreadable('This file took too long to read. Try a smaller or simpler file.'));
    }, EXTRACTION_TIMEOUT_MS);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Reads the text out of a student's counsellor attachment, entirely
 * in-process: PDF via pdf-parse, DOCX via jszip, TXT by decoding. Nothing is
 * sent to another service. Images and scanned PDFs are rejected rather than
 * guessed at. There is no OCR, so a file with no real text layer has nothing
 * to ground an answer in.
 */
@Injectable()
export class AttachmentTextExtractorService {
  private readonly logger = new Logger('AttachmentTextExtractor');

  /**
   * Identifies the file by extension AND content signature. The
   * browser-supplied MIME type is not trusted on its own, since some
   * browsers send application/octet-stream for DOCX.
   */
  detectKind(filename: string, buffer: Buffer): AttachmentKind {
    const ext = (filename.match(/\.[^.]+$/)?.[0] ?? '').toLowerCase();
    if (ext === '.pdf' && buffer.subarray(0, 1024).includes('%PDF-')) return 'pdf';
    if (ext === '.docx' && buffer.length > 4 && buffer.readUInt32BE(0) === 0x504b0304) return 'docx';
    if (ext === '.txt') return 'txt';
    throw unsupportedType();
  }

  async extract(filename: string, buffer: Buffer): Promise<ExtractedAttachmentText> {
    if (!buffer?.length) throw unreadable('This file is empty.');
    if (buffer.length > MAX_ATTACHMENT_BYTES) {
      throw new DomainException('ATTACHMENT_TOO_LARGE', 'Files can be at most 10 MB.', HttpStatus.PAYLOAD_TOO_LARGE);
    }
    const kind = this.detectKind(filename, buffer);

    let raw: string;
    let pageCount: number | undefined;
    if (kind === 'pdf') {
      ({ text: raw, pageCount } = await this.extractPdf(buffer));
    } else if (kind === 'docx') {
      raw = await this.extractDocx(buffer);
    } else {
      raw = decodeText(buffer);
    }

    const { text, truncated } = normalizeExtractedText(raw);
    if (!text) {
      throw unreadable(kind === 'pdf'
        ? 'No readable text was found in this PDF. Scanned pages and photos aren’t supported yet — try a text-based PDF, DOCX or TXT.'
        : 'No readable text was found in this file.');
    }
    return { kind, mimeType: CANONICAL_MIME[kind], text, pageCount, truncated };
  }

  private async extractPdf(buffer: Buffer): Promise<{ text: string; pageCount: number }> {
    // Lazy-loaded so pdf-parse's optional native @napi-rs/canvas binding
    // never blocks server startup on platforms without its native binary.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { PDFParse } = require('pdf-parse') as typeof import('pdf-parse');
    // pdf.js may transfer (detach) the bytes it is given, so pass a copy.
    const parser = new PDFParse({ data: new Uint8Array(buffer), verbosity: 0 });
    try {
      const result = await withTimeout(
        parser.getText({ first: MAX_PDF_PAGES, pageJoiner: '' }),
        () => { parser.destroy().catch(() => undefined); },
      );
      const pages = result.pages.map(p => ({ num: p.num, text: p.text.trim() })).filter(p => p.text);
      const text = pages.length > 1
        ? pages.map(p => `[Page ${p.num}]\n${p.text}`).join('\n\n')
        : (pages[0]?.text ?? '');
      return { text, pageCount: result.total };
    } catch (err) {
      if (err instanceof DomainException) throw err;
      const name = (err as Error)?.name;
      if (name === 'PasswordException') throw unreadable('This PDF is password-protected. Remove the password and attach it again.');
      this.logger.warn(`PDF extraction failed (${name ?? 'unknown error'})`);
      throw unreadable('This PDF could not be read. It may be damaged — try exporting it again.');
    } finally {
      await parser.destroy().catch(() => undefined);
    }
  }

  private async extractDocx(buffer: Buffer): Promise<string> {
    let xml: string;
    try {
      const zip = await JSZip.loadAsync(buffer);
      const entry = zip.file('word/document.xml');
      if (!entry) throw unreadable('This file is not a valid Word document.');
      // jszip exposes the declared uncompressed size only through a private
      // field, so check it before inflating to stop zip bombs.
      const declared = (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize;
      if (typeof declared === 'number' && declared > MAX_DOCX_XML_BYTES) {
        throw unreadable('This Word document is too large to read.');
      }
      xml = await withTimeout(entry.async('string'), () => undefined);
    } catch (err) {
      if (err instanceof DomainException) throw err;
      this.logger.warn(`DOCX extraction failed (${(err as Error)?.name ?? 'unknown error'})`);
      throw unreadable('This Word document could not be read. It may be damaged — try saving it again.');
    }
    if (xml.length > MAX_DOCX_XML_BYTES) throw unreadable('This Word document is too large to read.');
    return docxXmlToText(xml);
  }
}
