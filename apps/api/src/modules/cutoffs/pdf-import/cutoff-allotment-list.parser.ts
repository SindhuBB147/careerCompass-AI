import { ExtractedRow, ExtractedTable, ParsedCutoffGrid } from './cutoff-grid-table.parser';
import { PdfPageText, PdfTextItem } from './pdf-layout.types';

/**
 * Reader for KEA's UGNEET "FINAL SEAT ALLOTMENT LIST" PDFs (one row per
 * candidate):
 *
 *   SL.NO | All India Rank | Course Code | Name of the College | Course Name | Allotted Category | Course_fees | Status
 *   1     | 26918          | D101DG      | Government Dental … | BDS-GOVT.   | GM                | 49350       | Allotted
 *
 * KEA publishes no cutoff rank in these lists. A closing rank is derived as
 * the highest All India Rank holding a seat in the list for one college,
 * course code (college + programme + seat type), programme and category.
 * Every seat-holding status counts ("Allotted", "Reported", "Round-1
 * Reported", "Not Upgraded", "Upgraded", "Newly Allotted"): the list is the
 * seat position at the end of the round, as KEA published it.
 *
 * Output uses the cutoff-grid shape so the import pipeline (mapping, review,
 * duplicate checks, provenance, confirm) is unchanged: one row per derived
 * cell, its page being the page of the candidate that sets the closing rank.
 * Nothing is dropped silently: every candidate row must have a serial number,
 * rank, course code, course name and category, serial numbers must run
 * 1…N without gaps, and the evidence (allotments, lowest rank, serial of the
 * closing candidate, statuses) travels with each cell.
 */

export const ALLOTMENT_TITLE_RE = /SEAT\s+ALLOTMENT\s+LIST/i;
const COURSE_CODE_RE = /^[A-Z]\d{3}[A-Z]{2}$/;
/** Programme + seat type as printed: "MBBS-GOVT.", "BDS-PRIV.", "BAMS-Govt", "BHMS-MNG", "MBBS-NRI". */
// 2025 lists print "OTHERS" for what 2026 prints as "MNG" (same course-code letter Q, same OTH category).
const COURSE_NAME_RE = /^(MBBS|BDS|BAMS|BHMS|BUMS|BSMS|BNYS)\s*-\s*(GOVT|PRIV|MNG|NRI|OTHERS)\.?$/i;
// Read any printed category token ("S-G" included); unknown ones are held by the category check, never dropped.
const CATEGORY_RE = /^[0-9A-Z][0-9A-Z-]{0,5}$/;
/** Statuses that mean the candidate holds the seat at the end of the round. */
// "Reproted" is KEA's own misspelling of "Reported" in its 2025 AYUSH Round 2 list.
const SEAT_HOLDING_STATUS = /^(Allotted|Allotted\s+in\s+Round-\d+|Reported|Reproted|Round-\d+\s+Reported|Not\s+Upgraded|Upgraded|Newly\s+Allotted)$/i;

export interface AllotmentEvidence {
  allotments: number;
  lowestRank: number;
  closingSerial: number;
  statuses: Record<string, number>;
}

export interface AllotmentCandidate {
  serial: number;
  rank: number;
  courseCode: string;
  collegeCode: string;
  collegeName: string;
  programme: string;
  seatType: string;
  printedCourseName: string;
  category: string;
  status: string;
  page: number;
}

export function isAllotmentList(pages: PdfPageText[]): boolean {
  const items = pages[0]?.items ?? [];
  const first = items.map(i => i.str).join(' ');
  // KEA's 2023 lists label the course-code column "College" / "Type" (two lines) instead of "Course Code".
  const codeHeader = /Course\s+Code/i.test(first) || (items.some(i => i.str.trim() === 'College') && items.some(i => i.str.trim() === 'Type'));
  return ALLOTMENT_TITLE_RE.test(first) && /SL\.?\s*NO/i.test(first) && codeHeader;
}

interface Columns { college: number; courseName: number; category: number; fees: number; status: number; headerBottom: number }

function readColumns(items: PdfTextItem[]): Columns | null {
  const at = (re: RegExp) => items.find(i => re.test(i.str.trim()));
  // 2023 lists print "Name of the Medical College Allotted." for every programme.
  const college = at(/^Name of the (?:Medical\s+)?College/i), status = at(/^Status$/i);
  // Some lists split header labels over two lines ("Course" / "Name", "Cours" / "e_fees").
  const courseName = at(/^Course Name$/i) ?? items.find(i => i.str.trim() === 'Name' && items.some(c => c.str.trim() === 'Course' && Math.abs(c.x - i.x) < 12 && c.y < i.y && i.y - c.y < 16));
  const fees = at(/^Course_?fees$/i) ?? at(/^Cours$/i) ?? at(/^e_fees$/i);
  const category = items.find(i => /^Category$/i.test(i.str.trim()));
  // KEA's 2025 first-round lists have no Status column.
  if (!college || !courseName || !fees || !category) return null;
  return { college: college.x - 12, courseName: courseName.x - 12, category: category.x - 8, fees: fees.x - 6, status: status ? status.x - 12 : Infinity, headerBottom: Math.max(college.y, category.y) };
}

export function readAllotmentCandidates(pages: PdfPageText[]): { candidates: AllotmentCandidate[]; warnings: string[] } {
  const candidates: AllotmentCandidate[] = [];
  const warnings: string[] = [];
  let columns: Columns | null = null;
  for (const rawPage of pages) {
    // KEA's KIMS mop-up list prints each candidate's previous-round seat on the right half ("PREVIOUS ROUND STATUS");
    // only the left half is this round's allotment.
    const previous = rawPage.items.find(i => /^PREVIOUS ROUND STATUS$/i.test(i.str.trim()));
    const rightCode = previous ? rawPage.items.filter(i => /^Course Code$/i.test(i.str.trim()) && i.x > 300).sort((a, b) => a.x - b.x)[0] : undefined;
    const page = rightCode ? { ...rawPage, items: rawPage.items.filter(i => i.x < rightCode.x - 4) } : rawPage;
    columns = readColumns(page.items) ?? columns;
    if (!columns) { warnings.push(`Page ${page.pageNumber}: no allotment-list header found.`); continue; }
    const cols = columns;
    const anchors = page.items.filter(i => COURSE_CODE_RE.test(i.str.trim())).sort((a, b) => a.y - b.y);
    if (!anchors.length) continue;
    const nearest = (y: number) => anchors.reduce((best, a) => (Math.abs(a.y - y) < Math.abs(best.y - y) ? a : best), anchors[0]);
    const parts = new Map<PdfTextItem, { left: PdfTextItem[]; college: PdfTextItem[]; course: PdfTextItem[]; category: PdfTextItem[]; status: PdfTextItem[] }>();
    for (const a of anchors) parts.set(a, { left: [], college: [], course: [], category: [], status: [] });
    for (const item of page.items) {
      const s = item.str.trim();
      if (!s || COURSE_CODE_RE.test(s)) continue;
      const a = nearest(item.y);
      const p = parts.get(a)!;
      const dy = Math.abs(a.y - item.y);
      if (item.x < a.x) { if (dy <= 3) p.left.push(item); continue; }
      if (item.x >= cols.status) { if (dy <= 12) p.status.push(item); continue; }
      if (item.x >= cols.fees) {
        // Fee is numeric (or "N/A" where KEA printed no fee); a wide status ("Not Upgraded", "Newly Allotted") can start
        // left of the Status column.
        if (!/^(\d+|N\/A)$/i.test(s) && dy <= 12) p.status.push(item);
        continue;
      }
      // The programme ("MBBS-GOVT.") is recognised by its pattern on the row line; its column can start a few
      // points left of the header. The category is the token after it.
      if (dy <= 3 && COURSE_NAME_RE.test(s)) { p.course.push(item); continue; }
      if (item.x >= cols.category) { if (dy <= 3) p.category.push(item); continue; }
      // A long course name can wrap around the row line ("BAMS-" / "OTHERS").
      if (item.x >= cols.courseName) { if (dy <= 12) p.course.push(item); continue; }
      // College-name fragments are assigned below, as whole blocks.
    }
    // A college name wraps over several lines ~10pt apart, with a wider gap before the next name; the candidate's row
    // line lies inside its own block. Group the college column into blocks and give each block to the row it contains.
    // Only below this page's header row: the title, publication date and column labels sit in the same x range.
    const headerBottom = readColumns(page.items)?.headerBottom ?? -Infinity;
    // The college column starts right after the course code (its header is centred further right).
    const collegeLeft = Math.min(cols.college, Math.max(...anchors.map(a => a.x + a.w)) + 2);
    const collegeItems = page.items.filter(i => i.str.trim() && i.x >= collegeLeft && i.x < cols.courseName && !COURSE_CODE_RE.test(i.str.trim()) && !COURSE_NAME_RE.test(i.str.trim()) && i.y > headerBottom + 2 && i.y > anchors[0].y - 60);
    const lines: Array<{ y: number; items: PdfTextItem[] }> = [];
    for (const item of [...collegeItems].sort((a, b) => a.y - b.y || a.x - b.x)) {
      const last = lines[lines.length - 1];
      if (last && Math.abs(last.y - item.y) <= 1.6) last.items.push(item); else lines.push({ y: item.y, items: [item] });
    }
    const blocks: Array<{ top: number; bottom: number; items: PdfTextItem[] }> = [];
    for (const line of lines) {
      const last = blocks[blocks.length - 1];
      if (last && line.y - last.bottom <= 12.5) { last.bottom = line.y; last.items.push(...line.items); }
      else blocks.push({ top: line.y, bottom: line.y, items: [...line.items] });
    }
    for (const block of blocks) {
      const inside = anchors.filter(a => a.y >= block.top - 3 && a.y <= block.bottom + 3);
      const owner = inside.length === 1 ? inside[0] : nearest((block.top + block.bottom) / 2);
      // A block with no row line inside it belongs to a row only if it touches that row's line.
      if (!inside.length && Math.min(Math.abs(owner.y - block.top), Math.abs(owner.y - block.bottom)) > 14) continue;
      parts.get(owner)!.college.push(...block.items);
    }
    for (const a of anchors) {
      const p = parts.get(a)!;
      // 2025 lists print tie-broken half ranks ("59231.5").
      const nums = p.left.filter(i => /^\d+(\.\d+)?$/.test(i.str.trim())).sort((x, y) => x.x - y.x);
      const courseText = p.course.sort((x, y) => x.y - y.y || x.x - y.x).map(i => i.str.trim())
        .reduce((acc, t) => (acc && !acc.endsWith('-') ? `${acc} ${t}` : `${acc}${t}`), '').trim();
      const course = courseText.match(COURSE_NAME_RE);
      const courseRight = p.course.length ? Math.max(...p.course.map(i => i.x + i.w)) : -Infinity;
      const category = p.category.filter(i => i.x >= courseRight - 1).map(i => i.str.trim()).join('');
      const status = p.status.sort((x, y) => x.y - y.y || x.x - y.x).map(i => i.str.trim()).join(' ').replace(/\s+/g, ' ').trim();
      const code = a.str.trim();
      if (nums.length !== 2 || !/^\d+$/.test(nums[0].str.trim()) || !course || !CATEGORY_RE.test(category)) {
        warnings.push(`Page ${page.pageNumber}: candidate row at course code ${code} could not be read (serial/rank "${nums.map(n => n.str).join(' ')}", course "${courseText}", category "${category}").`);
        continue;
      }
      candidates.push({
        serial: Number(nums[0].str), rank: Number(nums[1].str), courseCode: code, collegeCode: code.slice(0, 4),
        collegeName: p.college.sort((x, y) => x.y - y.y || x.x - y.x).map(i => i.str.trim()).join(' ').replace(/\s+/g, ' ').trim(),
        programme: course[1].toUpperCase(), seatType: course[2].toUpperCase(), printedCourseName: courseText,
        category, status, page: page.pageNumber,
      });
    }
  }
  // Completeness: serial numbers 1…N, each exactly once.
  const serials = candidates.map(c => c.serial).sort((a, b) => a - b);
  const max = serials.length ? serials[serials.length - 1] : 0;
  const seen = new Set<number>();
  const dupes = serials.filter(s => (seen.has(s) ? true : (seen.add(s), false)));
  const missing: number[] = [];
  for (let s = 1; s <= max && missing.length < 20; s++) if (!seen.has(s)) missing.push(s);
  if (dupes.length) warnings.push(`Serial numbers read twice: ${[...new Set(dupes)].slice(0, 20).join(', ')}.`);
  if (missing.length) warnings.push(`Serial numbers missing between 1 and ${max}: ${missing.join(', ')}${missing.length === 20 ? ' …' : ''}.`);
  const nonHolding = candidates.filter(c => c.status && !SEAT_HOLDING_STATUS.test(c.status));
  if (nonHolding.length) warnings.push(`${nonHolding.length} row(s) carry a status that does not hold a seat (e.g. "${nonHolding[0].status}"); they are not counted.`);
  return { candidates, warnings };
}

/** Most frequent reconstruction of each college's printed name (fragments wrap around the row). */
function collegeNames(candidates: AllotmentCandidate[]): Map<string, string> {
  const counts = new Map<string, Map<string, number>>();
  for (const c of candidates) {
    const m = counts.get(c.collegeCode) ?? new Map<string, number>();
    m.set(c.collegeName, (m.get(c.collegeName) ?? 0) + 1);
    counts.set(c.collegeCode, m);
  }
  return new Map([...counts].map(([code, m]) => [code, [...m].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0][0]]));
}

export function parseAllotmentList(pages: PdfPageText[]): ParsedCutoffGrid & { candidates: number } {
  const { candidates, warnings } = readAllotmentCandidates(pages);
  const holders = candidates.filter(c => !c.status || SEAT_HOLDING_STATUS.test(c.status));
  const names = collegeNames(holders);
  const groups = new Map<string, AllotmentCandidate[]>();
  for (const c of holders) {
    const key = `${c.courseCode}|${c.programme}|${c.seatType}|${c.category}`;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  // Group by course code (one "table" per college + programme + seat type), categories as its rows.
  const byCourse = new Map<string, AllotmentCandidate[][]>();
  for (const g of groups.values()) byCourse.set(`${g[0].courseCode}|${g[0].programme}|${g[0].seatType}`, [...(byCourse.get(`${g[0].courseCode}|${g[0].programme}|${g[0].seatType}`) ?? []), g]);
  const rows: Array<ExtractedRow & { derived: AllotmentEvidence }> = [];
  const tables: ExtractedTable[] = [];
  [...byCourse.entries()].sort((a, b) => a[0].localeCompare(b[0])).forEach(([key, gs], tableIndex) => {
    const [courseCode, programme, seatType] = key.split('|');
    const collegeCode = courseCode.slice(0, 4);
    gs.sort((a, b) => a[0].category.localeCompare(b[0].category)).forEach((g, rowIndexInTable) => {
      const closing = g.reduce((m, c) => (c.rank > m.rank ? c : m), g[0]);
      const statuses: Record<string, number> = {};
      g.forEach(c => { const s = c.status || '(none)'; statuses[s] = (statuses[s] ?? 0) + 1; });
      rows.push({
        page: closing.page, pageEnd: closing.page, y: 0, tableIndex, rowIndexInTable, tableContinued: false,
        collegeCode, collegeHeading: names.get(collegeCode) ?? closing.collegeName, collegeHeadingPage: closing.page,
        seatType, courseName: programme, courseNameLines: [closing.printedCourseName], courseCode,
        cells: [{ category: closing.category, columnIndex: 0, raw: String(closing.rank), wrapped: false, offset: 0 }],
        issues: [],
        derived: { allotments: g.length, lowestRank: Math.min(...g.map(c => c.rank)), closingSerial: closing.serial, statuses },
      });
    });
    tables.push({ index: tableIndex, page: gs[0][0].page, pageEnd: gs[0][0].page, collegeCode, collegeHeading: names.get(collegeCode) ?? null, headers: gs.map(g => g[0].category), rowCount: gs.length, spansPages: false });
  });
  const title = pages[0]?.items.filter(i => i.y < 110).sort((a, b) => a.y - b.y || a.x - b.x) ?? [];
  const preamble = title.map(i => ({ page: 1, text: i.str.trim() })).filter(l => l.text);
  // A title drawn as two text runs on one line ("UG NEET -2023 AYUSH MOPUP" + "ROUND SEAT ALLOTMENT LIST") is also
  // offered joined, after the single runs, so a label that spans both runs can be read.
  const sameLine: PdfTextItem[][] = [];
  for (const item of title) {
    const last = sameLine[sameLine.length - 1];
    if (last && Math.abs(last[0].y - item.y) <= 2) last.push(item); else sameLine.push([item]);
  }
  for (const line of sameLine) if (line.length > 1) preamble.push({ page: 1, text: line.map(i => i.str.trim()).filter(Boolean).join(' ') });
  const pageStats = pages.map(p => {
    const onPage = holders.filter(c => c.page === p.pageNumber);
    return { page: p.pageNumber, tables: 0, rows: onPage.length, cells: onPage.length, textItems: p.items.length };
  });
  return { pageCount: pages.length, preamble, footers: [], tables, rows, warnings, pageStats, candidates: candidates.length };
}
