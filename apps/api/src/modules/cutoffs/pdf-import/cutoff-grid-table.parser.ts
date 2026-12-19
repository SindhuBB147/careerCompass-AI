import { PdfPageText, PdfTextItem } from './pdf-layout.types';

/**
 * Parser for the KEA-style cutoff grid used by the official KCET (and KEA
 * UGNEET) round-wise cutoff PDFs:
 *
 *   College: E001 <name and address>
 *   | Course Name | 1G | 1K | ... | STR |
 *   | <course>    | 7848.5 | -- | ... |
 *
 * Each table has its own header row, so columns are rebuilt per table from
 * the header tokens' centres rather than assumed. A table whose rows run
 * onto the next page continues under the last college heading (and header,
 * if the new page does not repeat it). Values are kept exactly as printed;
 * a value wrapped onto a second line inside its cell is joined and flagged.
 *
 * KEA's 2024 lists use an older layout of the same grid:
 *
 *   1   E001   <name>   <town>
 *   | 1G | 1K | ... | STR |            (no "Course Name" label)
 *   | AI Artificial | 9684 | -- | ... | (row starts with KEA's course code)
 *
 * Their font is monospaced and every value is centred on its column, so a
 * run of adjacent values printed without a space ("100810122670") is split
 * back into columns by each character's position.
 *
 * The parser never drops a row it cannot read: malformed rows are emitted
 * with issues so the import preview can route them to manual review.
 */

export type RowIssueCode =
  | 'missing_cells'
  | 'extra_cells'
  | 'cell_collision'
  | 'off_grid_value'
  | 'cell_offset'
  | 'no_values'
  | 'no_college_heading'
  | 'no_header_row'
  | 'continued_across_pages'
  | 'orphan_text';

export interface RowIssue {
  code: RowIssueCode;
  message: string;
  column?: string;
}

export interface ExtractedCell {
  /** Column header exactly as published (e.g. "2AG", "S1R", "GMP"). */
  category: string;
  columnIndex: number;
  /** Cell text exactly as printed, fragments joined when the value wrapped. */
  raw: string;
  /** True when the printed value wrapped onto a second line in its cell. */
  wrapped: boolean;
  /** Distance of the cell's centre from its column centre, in points. */
  offset: number;
}

export interface ExtractedRow {
  page: number;
  /** Last page this row's text appears on (differs only for split rows). */
  pageEnd: number;
  y: number;
  tableIndex: number;
  rowIndexInTable: number;
  /** True when this row's table started on an earlier page. */
  tableContinued: boolean;
  collegeCode: string | null;
  collegeHeading: string | null;
  collegeHeadingPage: number | null;
  seatType: string | null;
  courseName: string;
  courseNameLines: string[];
  /** KEA course code printed at the start of the row (2024 layout), e.g. "CS"; null when none is printed. */
  courseCode: string | null;
  cells: ExtractedCell[];
  issues: RowIssue[];
}

export interface ExtractedTable {
  index: number;
  page: number;
  pageEnd: number;
  collegeCode: string | null;
  collegeHeading: string | null;
  headers: string[];
  rowCount: number;
  spansPages: boolean;
}

export interface ParsedCutoffGrid {
  pageCount: number;
  /** Text above the first table (title block) and every "Seat Type" line, with pages. */
  preamble: Array<{ page: number; text: string }>;
  footers: Array<{ page: number; text: string; pageNumber?: number; pageTotal?: number; generatedOn?: string }>;
  tables: ExtractedTable[];
  rows: ExtractedRow[];
  warnings: string[];
  pageStats: Array<{ page: number; tables: number; rows: number; cells: number; textItems: number }>;
}

interface Line {
  y: number;
  items: PdfTextItem[];
  text: string;
}

interface Column {
  label: string;
  center: number;
}

interface TableState {
  index: number;
  page: number;
  pageEnd: number;
  collegeCode: string | null;
  collegeHeading: string | null;
  collegeHeadingPage: number | null;
  columns: Column[];
  spacing: number;
  nameBoundary: number;
  /** Header row printed category labels only (2024 layout); rows then start with a course code. */
  labelOnly: boolean;
  rows: RowBuilder[];
  continued: boolean;
}

interface CellPart {
  text: string;
  offset: number;
  fromStartLine: boolean;
}

interface RowBuilder {
  page: number;
  pageEnd: number;
  y: number;
  table: TableState;
  tableContinued: boolean;
  seatType: string | null;
  nameLines: Array<{ text: string; width: number }>;
  cells: Map<number, CellPart[]>;
  startLineValueCount: number;
  issues: RowIssue[];
}

const LINE_TOLERANCE = 1.6;
// KEA 2026 prints "College: E001 Name"; the 2025 lists print "College: (E001)Name".
export const HEADING_RE = /^College\s*:\s*\(?\s*([A-Z]{1,2}\d{2,4})(?:\s*\)|\b)\s*(.*)$/i;
// KEA 2024 prints "1   E001   University of Visvesvaraya College of Engineering   Bangalore".
export const SERIAL_HEADING_RE = /^\d{1,4}\s+([A-Z]{1,2}\d{2,4})\s+([A-Za-z(].*)$/;
// A 2024 header row is category labels only ("1G 1K … STR", "GMP GMPH MC NC1 … OPN").
const CATEGORY_LABEL_RE = /^(?=.*[A-Z])[0-9]?[A-Z]{1,4}[0-9]?[A-Z]?$/;
const CATEGORY_ANCHOR_RE = /^(1|2A|2B|3A|3B)[A-Z]|^(GM|SC|ST)[A-Z]*$|^(NRI|OPN|GMP)$/;
// KEA 2024 course rows start with the two-character course code ("CS Computers", "BP B.Pharma").
export const PRINTED_COURSE_CODE_RE = /^([A-Z][A-Z0-9])\s+(\S.*)$/;
// Print time stamp ("30-AUG-24 04:44 PM") that can share a line with the first heading.
const DATE_STAMP_RE = /\s*\b\d{1,2}-[A-Z]{3}-\d{2}(?:\s+\d{1,2}:\d{2}\s*[AP]M)?\s*$/i;
// 2024 lists repeat the title and print time at the top of every page.
const PAGE_BANNER_RE = /^[A-Za-z].*\bCUT-?\s*OFF\b.*\bRANK|^\d{1,2}-[A-Z]{3}-\d{2}(?:\s+\d{1,2}:\d{2}\s*[AP]M)?$/i;
const FOOTER_RE = /(SC sub category abbreviation|Generated on\s*:|Page\s+\d+\s+of\s+\d+)/i;
const SEAT_TYPE_RE = /^Seat\s*Type\s*:\s*(.+)$/i;
const VALUE_TOKEN_RE = /^(--|-|[0-9][0-9.,]*|[0-9.]+)$/;

/** Split runs that contain spaces into per-token items with proportional x. */
function splitItems(items: PdfTextItem[]): PdfTextItem[] {
  const out: PdfTextItem[] = [];
  for (const item of items) {
    const str = item.str.replace(/\s+$/g, '');
    if (!str.trim()) continue;
    if (!/\s/.test(str.trim()) || /^course\s+name$/i.test(str.trim()) || HEADING_RE.test(str.trim()) || str.length > 40) {
      out.push({ ...item, str: str.trim() });
      continue;
    }
    // Only split runs made purely of value-like tokens (e.g. "1G 1K" or
    // "123 --"); course names and headings keep their spaces.
    const tokens = str.trim().split(/\s+/);
    if (!tokens.every(t => VALUE_TOKEN_RE.test(t) || /^[0-9A-Z]{1,4}$/.test(t))) {
      out.push({ ...item, str: str.trim() });
      continue;
    }
    const charW = item.w / Math.max(1, str.length);
    let cursor = 0;
    for (const token of tokens) {
      const idx = str.indexOf(token, cursor);
      out.push({ str: token, x: item.x + idx * charW, y: item.y, w: token.length * charW, h: item.h });
      cursor = idx + token.length;
    }
  }
  return out;
}

function groupLines(items: PdfTextItem[]): Line[] {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: Line[] = [];
  for (const item of sorted) {
    const line = lines.length ? lines[lines.length - 1] : undefined;
    if (line && Math.abs(line.y - item.y) <= LINE_TOLERANCE) line.items.push(item);
    else lines.push({ y: item.y, items: [item], text: '' });
  }
  for (const line of lines) {
    line.items.sort((a, b) => a.x - b.x);
    line.text = line.items.map(i => i.str).join(' ').replace(/\s+/g, ' ').trim();
  }
  return lines;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function readHeader(line: Line): { columns: Column[]; spacing: number; nameBoundary: number; labelOnly: boolean } | null {
  const nameItem = line.items.find(i => /^course\s*name$/i.test(i.str));
  if (!nameItem) return readLabelHeader(line);
  const columns = line.items
    .filter(i => i !== nameItem && i.x > nameItem.x)
    .map(i => ({ label: i.str.trim(), center: i.x + i.w / 2 }));
  if (columns.length < 2) return null;
  const spacing = median(columns.slice(1).map((c, idx) => c.center - columns[idx].center));
  return { columns, spacing, nameBoundary: columns[0].center - spacing / 2, labelOnly: false };
}

/** 2024 layout: a line made only of category labels, with no "Course Name" cell. */
function readLabelHeader(line: Line): { columns: Column[]; spacing: number; nameBoundary: number; labelOnly: boolean } | null {
  if (line.items.length < 6 || !line.items.every(i => CATEGORY_LABEL_RE.test(i.str.trim()))) return null;
  if (line.items.filter(i => CATEGORY_ANCHOR_RE.test(i.str.trim())).length < 3) return null;
  const columns = line.items.map(i => ({ label: i.str.trim(), center: i.x + i.w / 2 }));
  const spacing = median(columns.slice(1).map((c, idx) => c.center - columns[idx].center));
  return { columns, spacing, nameBoundary: columns[0].center - spacing / 2, labelOnly: true };
}

/**
 * Splits a run of adjacent cells that the PDF draws as one string
 * ("69405 48502 124574123121") into one item per column (KEA 2024 layout).
 *
 * In these lists every cell prints a value or "--", ranks have at most six
 * digits, and values touch only when two six-digit ranks sit side by side —
 * so a digit token longer than six is a whole number of six-digit ranks, and
 * the run's values fill consecutive columns. The first value is placed by the
 * run's left edge; the split is accepted only if the last value then lands
 * in the column at the run's right edge. Otherwise the characters are placed
 * by position, and any misfit is reported by the usual offset checks.
 */
function splitMergedRun(item: PdfTextItem, columns: Column[], spacing: number): Array<PdfTextItem & { splitFrom?: string }> {
  const str = item.str.trim();
  if (!/^[0-9.\- ]+$/.test(str) || !/\d/.test(str) || item.w <= spacing * 1.25) return [item];
  const charW = item.w / str.length;
  // Ranks have at most seven digits (NEET all-India ranks pass 10 lakh); touching ranks print without a space. Every
  // 6/7-digit partition of a joined token is tried; the accepted one fills exactly the columns the run spans and puts
  // its end values centred on their columns (values are centred and the font is monospaced).
  const raw = str.split(/\s+/);
  const options = raw.map(t => {
    if (!/^\d+$/.test(t) || t.length <= 7) return [[t]];
    const out: string[][] = [];
    const walk = (rest: string, acc: string[]) => {
      if (!rest) { out.push(acc); return; }
      for (const n of [6, 7]) if (rest.length >= n) walk(rest.slice(n), [...acc, rest.slice(0, n)]);
    };
    walk(t, []);
    return out;
  });
  let combos: string[][] = [[]];
  for (const opt of options) { combos = combos.flatMap(c => opt.map(o => [...c, ...o])); if (combos.length > 256) break; }
  const fits = combos.filter(tokens => tokens.every(t => /^(--|-|\d{1,7})$/.test(t))).map(tokens => {
    const firstCenter = item.x + (tokens[0].length * charW) / 2;
    const lastCenter = item.x + item.w - (tokens[tokens.length - 1].length * charW) / 2;
    const first = nearestColumn(columns, firstCenter);
    const last = nearestColumn(columns, lastCenter);
    return { tokens, first: first.index, ok: last.index - first.index + 1 === tokens.length && last.index < columns.length, err: Math.max(Math.abs(first.offset), Math.abs(last.offset)) };
  }).filter(f => f.ok).sort((x, y) => x.err - y.err);
  const best = fits[0];
  if (best && best.err <= spacing * 0.25 && (fits.length === 1 || fits[1].err - best.err >= charW / 3)) {
    return best.tokens.map((t, i) => {
      const center = columns[best.first + i].center;
      return { str: t, x: center - (t.length * charW) / 2, y: item.y, w: t.length * charW, h: item.h };
    });
  }
  const parts: Array<{ col: number; start: number; text: string }> = [];
  let afterSpace = true;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === ' ') { afterSpace = true; continue; }
    const col = nearestColumn(columns, item.x + (i + 0.5) * charW).index;
    const prev = parts[parts.length - 1];
    if (prev && prev.col === col && !afterSpace) prev.text += str[i];
    else parts.push({ col, start: i, text: str[i] });
    afterSpace = false;
  }
  // Placed by character position only: the row is flagged so an admin checks it against the PDF.
  return parts.map(p => ({ str: p.text, x: item.x + p.start * charW, y: item.y, w: p.text.length * charW, h: item.h, splitFrom: str }));
}

function nearestColumn(columns: Column[], center: number): { index: number; offset: number } {
  let best = 0;
  let bestDist = Infinity;
  columns.forEach((col, idx) => {
    const d = Math.abs(col.center - center);
    if (d < bestDist) { bestDist = d; best = idx; }
  });
  return { index: best, offset: center - columns[best].center };
}

/**
 * Rebuild the displayed course name from its wrapped lines. KEA wraps long
 * single words mid-word without a hyphen ("INSTRUMENTATIO" / "N ENGINEERING"),
 * so two fragments are joined without a space only when together they form
 * a known word. Matching never depends on this: aliases compare names with
 * all spaces removed.
 */
export function joinNameLines(lines: string[], vocabulary: Set<string> = new Set()): string {
  let out = '';
  lines.forEach((text, idx) => {
    if (idx === 0) { out = text; return; }
    const tail = out.match(/([A-Za-z]+)$/)?.[1] ?? '';
    const head = text.match(/^([A-Za-z]+)/)?.[1] ?? '';
    const glue = /-$/.test(out) || /^\)/.test(text)
      || (tail && head && vocabulary.has((tail + head).toUpperCase()) && !(vocabulary.has(tail.toUpperCase()) && vocabulary.has(head.toUpperCase())));
    out += (glue ? '' : ' ') + text;
  });
  return out.replace(/\s+/g, ' ').trim();
}

export function parseCutoffGrid(pages: PdfPageText[], opts: { vocabulary?: Set<string> } = {}): ParsedCutoffGrid {
  const result: ParsedCutoffGrid = { pageCount: pages.length, preamble: [], footers: [], tables: [], rows: [], warnings: [], pageStats: [] };
  const builders: RowBuilder[] = [];
  const tables: TableState[] = [];
  let currentTable: TableState | null = null;
  let pendingHeading: { code: string; heading: string; page: number } | null = null;
  let seatType: string | null = null;
  let seenFirstTable = false;

  for (const page of pages) {
    const lines = groupLines(splitItems(page.items));
    let tablesOnPage = 0;
    let lastRow: RowBuilder | null = null;
    let pageHasRowStart = false;

    for (const line of lines) {
      if (!line.text) continue;

      if (FOOTER_RE.test(line.text)) {
        const pageMatch = line.text.match(/Page\s+(\d+)\s+of\s+(\d+)/i);
        const genMatch = line.text.match(/Generated on\s*:\s*([0-9]{1,2}[-/][0-9]{1,2}[-/][0-9]{2,4})/i);
        result.footers.push({
          page: page.pageNumber, text: line.text,
          pageNumber: pageMatch ? Number(pageMatch[1]) : undefined,
          pageTotal: pageMatch ? Number(pageMatch[2]) : undefined,
          generatedOn: genMatch?.[1],
        });
        continue;
      }

      const seat = line.text.match(SEAT_TYPE_RE);
      if (seat) {
        seatType = seat[1].replace(/\s*cut-?\s*off\s*ranks?\s*$/i, '').trim();
        result.preamble.push({ page: page.pageNumber, text: line.text });
        continue;
      }

      if (seenFirstTable && PAGE_BANNER_RE.test(line.text)) continue;

      const heading = line.text.match(HEADING_RE) ?? line.text.match(SERIAL_HEADING_RE);
      if (heading) {
        pendingHeading = { code: heading[1].toUpperCase(), heading: heading[2].replace(DATE_STAMP_RE, '').trim(), page: page.pageNumber };
        currentTable = null;
        lastRow = null;
        continue;
      }

      const header = readHeader(line);
      if (header) {
        seenFirstTable = true;
        if (pendingHeading) {
          currentTable = {
            index: tables.length, page: page.pageNumber, pageEnd: page.pageNumber,
            collegeCode: pendingHeading.code, collegeHeading: pendingHeading.heading, collegeHeadingPage: pendingHeading.page,
            ...header, rows: [], continued: false,
          };
          tables.push(currentTable);
          tablesOnPage++;
          pendingHeading = null;
        } else if (currentTable) {
          // Header repeated at the top of a new page: same college continues.
          currentTable.columns = header.columns;
          currentTable.spacing = header.spacing;
          currentTable.nameBoundary = header.nameBoundary;
          if (page.pageNumber !== currentTable.page) currentTable.continued = true;
        } else {
          currentTable = {
            index: tables.length, page: page.pageNumber, pageEnd: page.pageNumber,
            collegeCode: null, collegeHeading: null, collegeHeadingPage: null,
            ...header, rows: [], continued: false,
          };
          tables.push(currentTable);
          tablesOnPage++;
          result.warnings.push(`Page ${page.pageNumber}: a table header has no "College:" heading above it.`);
        }
        lastRow = null;
        continue;
      }

      if (pendingHeading && !currentTable) {
        // Heading text that wrapped onto a second line before the header row.
        pendingHeading.heading = `${pendingHeading.heading} ${line.text}`.trim();
        continue;
      }

      if (!seenFirstTable || !currentTable) {
        if (!seenFirstTable) result.preamble.push({ page: page.pageNumber, text: line.text });
        else result.warnings.push(`Page ${page.pageNumber}: text outside any table was ignored for extraction: "${line.text.slice(0, 120)}"`);
        continue;
      }

      const table = currentTable;
      if (page.pageNumber !== table.page) { table.continued = true; table.pageEnd = page.pageNumber; }
      const nameItems = line.items.filter(i => i.x + i.w / 2 < table.nameBoundary);
      const valueItems = line.items.filter(i => i.x + i.w / 2 >= table.nameBoundary)
        .flatMap(i => splitMergedRun(i, table.columns, table.spacing));
      const assigned = valueItems.map(item => ({ item, ...nearestColumn(table.columns, item.x + item.w / 2) }));
      // 2024 layout: a course row can print a single value with no "--" padding ("MBBS-NRI 914907"); a line with a
      // course name and at least one value starts a row there.
      const isRowStart = assigned.length >= Math.max(3, Math.ceil(table.columns.length * 0.6))
        || (table.labelOnly && assigned.length >= 1 && nameItems.length > 0);
      const unsplit = [...new Set(valueItems.map(i => i.splitFrom).filter((t): t is string => !!t))];
      const unsplitIssues: RowIssue[] = unsplit.map(t => ({ code: 'cell_collision', message: `Values printed as one string ("${t.slice(0, 60)}") do not split into whole ranks; they were placed by position — check against the PDF.` }));

      if (isRowStart) {
        pageHasRowStart = true;
        const row: RowBuilder = {
          page: page.pageNumber, pageEnd: page.pageNumber, y: line.y, table,
          tableContinued: page.pageNumber !== table.page || table.continued,
          seatType, nameLines: [], cells: new Map(), startLineValueCount: assigned.length, issues: [...unsplitIssues],
        };
        if (nameItems.length) {
          const text = nameItems.map(i => i.str).join(' ').trim();
          const width = Math.max(...nameItems.map(i => i.x + i.w)) - Math.min(...nameItems.map(i => i.x));
          row.nameLines.push({ text, width });
        }
        for (const a of assigned) {
          const label = table.columns[a.index].label;
          if (Math.abs(a.offset) > table.spacing * 0.5) {
            row.issues.push({ code: 'off_grid_value', column: label, message: `Value "${a.item.str}" sits outside every column (nearest ${label}, ${a.offset.toFixed(1)}pt away).` });
            continue;
          }
          if (Math.abs(a.offset) > table.spacing * 0.3) {
            row.issues.push({ code: 'cell_offset', column: label, message: `Value "${a.item.str}" is ${a.offset.toFixed(1)}pt off the ${label} column centre — possible column shift.` });
          }
          const parts = row.cells.get(a.index) ?? [];
          if (parts.length) {
            row.issues.push({ code: 'cell_collision', column: label, message: `Two values ("${parts[0].text}", "${a.item.str}") fall in the ${label} column — possible column shift.` });
          }
          parts.push({ text: a.item.str, offset: a.offset, fromStartLine: true });
          row.cells.set(a.index, parts);
        }
        table.rows.push(row);
        builders.push(row);
        lastRow = row;
        continue;
      }

      // Continuation line: wrapped course-name text and/or wrapped values.
      let target = lastRow;
      if (!target && !pageHasRowStart && table.rows.length) {
        target = table.rows[table.rows.length - 1];
        target.issues.push({ code: 'continued_across_pages', message: `Row text continues from page ${target.page} onto page ${page.pageNumber}.` });
      }
      if (!target) {
        result.warnings.push(`Page ${page.pageNumber}: text before the first row of a table was not attached: "${line.text.slice(0, 120)}"`);
        continue;
      }
      target.pageEnd = page.pageNumber;
      target.issues.push(...unsplitIssues);
      if (nameItems.length) {
        const text = nameItems.map(i => i.str).join(' ').trim();
        const width = Math.max(...nameItems.map(i => i.x + i.w)) - Math.min(...nameItems.map(i => i.x));
        target.nameLines.push({ text, width });
      }
      for (const a of assigned) {
        const label = table.columns[a.index].label;
        if (Math.abs(a.offset) > table.spacing * 0.5) {
          target.issues.push({ code: 'off_grid_value', column: label, message: `Wrapped text "${a.item.str}" sits outside every column.` });
          continue;
        }
        const parts = target.cells.get(a.index) ?? [];
        if (!parts.length) {
          target.issues.push({ code: 'orphan_text', column: label, message: `Text "${a.item.str}" appears below the row in the ${label} column with no value above it.` });
        }
        parts.push({ text: a.item.str, offset: a.offset, fromStartLine: false });
        target.cells.set(a.index, parts);
      }
    }

    const rowsOnPage = builders.filter(r => r.page === page.pageNumber);
    result.pageStats.push({
      page: page.pageNumber,
      tables: tablesOnPage,
      rows: rowsOnPage.length,
      cells: rowsOnPage.reduce((n, r) => n + r.cells.size, 0),
      textItems: page.items.length,
    });
  }

  for (const row of builders) {
    const table = row.table;
    const cells: ExtractedCell[] = [];
    table.columns.forEach((col, idx) => {
      const parts = row.cells.get(idx);
      if (!parts || !parts.length) {
        row.issues.push({ code: 'missing_cells', column: col.label, message: `No value printed in the ${col.label} column.` });
        return;
      }
      const startParts = parts.filter(p => p.fromStartLine);
      cells.push({
        category: col.label,
        columnIndex: idx,
        raw: parts.map(p => p.text).join(''),
        wrapped: parts.length > 1 && startParts.length === 1,
        offset: startParts[0]?.offset ?? parts[0].offset,
      });
    });
    if (!row.table.collegeCode) row.issues.push({ code: 'no_college_heading', message: 'Row is not under any "College:" heading.' });
    if (cells.every(c => c.raw === '--' || c.raw === '-')) {
      // A fully "--" row is a legitimate "no allotment" row, not an issue.
    }
    const courseName = joinNameLines(row.nameLines.map(l => l.text), opts.vocabulary);
    const printedCode = table.labelOnly ? courseName.match(PRINTED_COURSE_CODE_RE) : null;
    result.rows.push({
      page: row.page, pageEnd: row.pageEnd, y: row.y,
      tableIndex: table.index, rowIndexInTable: table.rows.indexOf(row),
      tableContinued: row.tableContinued,
      collegeCode: table.collegeCode, collegeHeading: table.collegeHeading, collegeHeadingPage: table.collegeHeadingPage,
      seatType: row.seatType,
      courseName,
      courseNameLines: row.nameLines.map(l => l.text),
      courseCode: printedCode ? printedCode[1] : null,
      cells,
      issues: dedupeIssues(row.issues),
    });
    if (!courseName) {
      result.rows[result.rows.length - 1].issues.push({ code: 'no_values', message: 'Row has values but no course name.' });
    }
  }

  result.tables = tables.map(t => ({
    index: t.index, page: t.page, pageEnd: t.pageEnd, collegeCode: t.collegeCode, collegeHeading: t.collegeHeading,
    headers: t.columns.map(c => c.label), rowCount: t.rows.length, spansPages: t.pageEnd !== t.page,
  }));
  if (pendingHeading) result.warnings.push(`Page ${pendingHeading.page}: heading for ${pendingHeading.code} has no table below it.`);
  return result;
}

function dedupeIssues(issues: RowIssue[]): RowIssue[] {
  const seen = new Set<string>();
  return issues.filter(i => {
    const key = `${i.code}|${i.column ?? ''}|${i.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
