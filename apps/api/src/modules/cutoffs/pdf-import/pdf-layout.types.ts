/**
 * Layout primitives shared by the text-layer extractor, the optional OCR
 * adapter and the table parser. Coordinates are in the page's *viewed*
 * orientation (after /Rotate is applied): x grows to the right, y grows
 * downward, both in PDF points.
 */
export interface PdfTextItem {
  str: string;
  /** Left edge of the text run. */
  x: number;
  /** Baseline of the text run. */
  y: number;
  /** Advance width of the run. */
  w: number;
  /** Font height. */
  h: number;
}

export interface PdfPageText {
  pageNumber: number;
  width: number;
  height: number;
  items: PdfTextItem[];
  /** How the items were obtained. OCR is only used when a page has no text layer. */
  source: 'text-layer' | 'ocr';
}

export interface PdfTextDocument {
  pageCount: number;
  pages: PdfPageText[];
  /** Pages that had no usable text layer (likely scanned images). */
  scannedPages: number[];
  extractionMethod: 'text-layer' | 'ocr' | 'mixed';
  ocrEngine?: string;
}
