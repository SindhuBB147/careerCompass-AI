import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { PdfPageText, PdfTextDocument, PdfTextItem } from './pdf-layout.types';

const execFileAsync = promisify(execFile);

/** A page with fewer printable characters than this is treated as scanned. */
const MIN_TEXT_CHARS_PER_PAGE = 20;
// KEA UGNEET seat allotment lists run to ~620 pages.
export const MAX_IMPORT_PDF_PAGES = 1000;

export class PdfExtractionError extends Error {
  constructor(message: string, public readonly code: 'unreadable' | 'encrypted' | 'too_many_pages' | 'ocr_unavailable' | 'ocr_failed') {
    super(message);
  }
}

type Matrix = [number, number, number, number, number, number];

function multiply(m1: Matrix, m2: Matrix): Matrix {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

/**
 * Reads every page's text layer with positions in the page's viewed
 * orientation. Pages without a text layer are OCR'd only when an OCR engine
 * is available; otherwise extraction stops with `ocr_unavailable` so a
 * scanned PDF is never half-imported.
 */
export async function extractPdfText(buffer: Buffer, opts: { allowOcr?: boolean } = {}): Promise<PdfTextDocument> {
  // Lazy-loaded so pdf-parse's optional native @napi-rs/canvas binding
  // never blocks server startup on platforms without its native binary.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { PDFParse } = require('pdf-parse') as typeof import('pdf-parse');
  // pdf.js may detach the bytes it is given, so pass a copy.
  const parser = new PDFParse({ data: new Uint8Array(buffer), verbosity: 0 });
  const pages: PdfPageText[] = [];
  const scannedPages: number[] = [];
  try {
    let doc: any;
    try {
      // `load()` is private in the typings but is the documented way to reach the pdf.js document.
      doc = await (parser as unknown as { load(): Promise<any> }).load();
    } catch (err) {
      const name = (err as Error)?.name;
      if (name === 'PasswordException') throw new PdfExtractionError('This PDF is password-protected.', 'encrypted');
      throw new PdfExtractionError('This PDF could not be read. It may be damaged.', 'unreadable');
    }
    const pageCount: number = doc.numPages;
    if (pageCount > MAX_IMPORT_PDF_PAGES) {
      throw new PdfExtractionError(`This PDF has ${pageCount} pages; the limit is ${MAX_IMPORT_PDF_PAGES}.`, 'too_many_pages');
    }
    for (let n = 1; n <= pageCount; n++) {
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: 1 });
      const vt = viewport.transform as Matrix;
      const content = await page.getTextContent();
      const items: PdfTextItem[] = [];
      let chars = 0;
      for (const raw of content.items as any[]) {
        if (typeof raw.str !== 'string' || !raw.str.trim()) continue;
        const t = multiply(vt, raw.transform as Matrix);
        const h = Math.hypot(t[2], t[3]) || Math.abs(raw.height) || 1;
        items.push({ str: raw.str, x: t[4], y: t[5], w: Math.abs(raw.width), h });
        chars += raw.str.replace(/\s/g, '').length;
      }
      if (chars < MIN_TEXT_CHARS_PER_PAGE) scannedPages.push(n);
      pages.push({ pageNumber: n, width: viewport.width, height: viewport.height, items, source: 'text-layer' });
      page.cleanup?.();
    }

    if (!scannedPages.length) return { pageCount, pages, scannedPages, extractionMethod: 'text-layer' };
    if (opts.allowOcr === false) {
      throw new PdfExtractionError(`Pages ${scannedPages.join(', ')} have no text layer (scanned) and OCR is disabled.`, 'ocr_unavailable');
    }
    const ocr = await ocrPages(buffer, scannedPages);
    for (const ocrPage of ocr.pages) {
      const idx = pages.findIndex(p => p.pageNumber === ocrPage.pageNumber);
      if (idx >= 0) pages[idx] = ocrPage;
    }
    return {
      pageCount, pages, scannedPages,
      extractionMethod: scannedPages.length === pageCount ? 'ocr' : 'mixed',
      ocrEngine: ocr.engine,
    };
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

async function which(cmd: string): Promise<string | null> {
  const configured = cmd === 'tesseract' ? process.env.OCR_TESSERACT_PATH : process.env.OCR_PDFTOPPM_PATH;
  if (configured) return configured;
  try {
    const { stdout } = await execFileAsync('/usr/bin/which', [cmd]);
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

/**
 * OCR fallback for scanned pages: rasterise with pdftoppm (Poppler) and read
 * word boxes with the tesseract CLI (TSV output), converted to the same
 * item shape as the text layer so the same table parser runs on both.
 */
async function ocrPages(buffer: Buffer, pageNumbers: number[]): Promise<{ engine: string; pages: PdfPageText[] }> {
  const [pdftoppm, tesseract] = await Promise.all([which('pdftoppm'), which('tesseract')]);
  if (!pdftoppm || !tesseract) {
    throw new PdfExtractionError(
      `Pages ${pageNumbers.join(', ')} are scanned images. OCR needs the "pdftoppm" and "tesseract" tools on the API host` +
      ` (missing: ${[!pdftoppm && 'pdftoppm', !tesseract && 'tesseract'].filter(Boolean).join(', ')}). Nothing was extracted.`,
      'ocr_unavailable',
    );
  }
  const dir = await mkdtemp(join(tmpdir(), 'cutoff-ocr-'));
  const DPI = 300;
  const scale = 72 / DPI;
  try {
    const pdfPath = join(dir, 'source.pdf');
    await writeFile(pdfPath, buffer);
    const pages: PdfPageText[] = [];
    for (const n of pageNumbers) {
      await execFileAsync(pdftoppm, ['-r', String(DPI), '-f', String(n), '-l', String(n), '-png', pdfPath, join(dir, `p${n}`)], { maxBuffer: 64 * 1024 * 1024 });
      const image = (await readdir(dir)).find(f => f.startsWith(`p${n}`) && f.endsWith('.png'));
      if (!image) throw new PdfExtractionError(`Page ${n} could not be rasterised for OCR.`, 'ocr_failed');
      const { stdout } = await execFileAsync(tesseract, [join(dir, image), 'stdout', '--psm', '6', 'tsv'], { maxBuffer: 64 * 1024 * 1024 });
      const items: PdfTextItem[] = [];
      let maxX = 0;
      let maxY = 0;
      for (const line of stdout.split('\n').slice(1)) {
        const cols = line.split('\t');
        if (cols.length < 12) continue;
        const [level, , , , , , left, top, width, height, conf, text] = cols;
        if (level !== '5' || !text?.trim() || Number(conf) < 0) continue;
        const x = Number(left) * scale;
        const h = Number(height) * scale;
        const y = (Number(top) + Number(height)) * scale;
        items.push({ str: text.trim(), x, y, w: Number(width) * scale, h });
        maxX = Math.max(maxX, x + Number(width) * scale);
        maxY = Math.max(maxY, y);
      }
      pages.push({ pageNumber: n, width: maxX, height: maxY, items, source: 'ocr' });
    }
    return { engine: 'tesseract', pages };
  } catch (err) {
    if (err instanceof PdfExtractionError) throw err;
    throw new PdfExtractionError(`OCR failed: ${(err as Error).message}`, 'ocr_failed');
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** Reads the plain text of one file for tests and scripts. */
export async function extractPdfFile(path: string, opts: { allowOcr?: boolean } = {}): Promise<PdfTextDocument> {
  return extractPdfText(await readFile(path), opts);
}
