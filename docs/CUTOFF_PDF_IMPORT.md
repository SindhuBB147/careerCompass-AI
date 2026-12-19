# Official cutoff PDF import (round-wise)

Admin Portal → Cutoffs → **Official PDF Import** (`/admin/cutoffs/pdf-import`) turns an official
KEA (KCET / UGNEET) or COMEDK round-wise cutoff PDF into verified records in the existing
`cutoffs` collection. Nothing is written until an admin confirms, and the original PDF is kept.

## Flow

1. **Upload** (`POST /admin/cutoffs/pdf-imports`, `data_manager` / `super_admin`). The file is stored at
   `apps/api/storage/cutoff-imports/<importId>/<sha256>.pdf` (gitignored). Re-uploading the same file is
   flagged by its SHA-256.
2. **Extract** (`pdf-import/pdf-text-extractor.ts`, `cutoff-grid-table.parser.ts`). The text layer is read
   with pdf.js in the page's viewed orientation; each table's columns come from its own header row, so
   layouts can differ between tables. Tables that run onto the next page continue under the last
   `College:` heading. A value that wraps inside its cell is joined and flagged. Pages with no text
   layer are OCR'd only if `pdftoppm` and `tesseract` are on the API host (`OCR_PDFTOPPM_PATH`,
   `OCR_TESSERACT_PATH`); otherwise the import fails with a clear message.
3. **Detect** exam, year, round, quota (seat type), authority and stream from the PDF text
   (`cutoff-pdf-metadata.ts`), each with the line and page it came from. Mock allotments, conflicting
   years and unreadable values block the import. Values the admin types at upload are used only when the
   PDF does not print them; a disagreement blocks the import.
4. **Map** each published rank (`cutoff-row-mapper.ts`):
   - **College**: official code — the college's `collegeId`, an `alternateAdmissionCodes` entry for the
     exam, or the code earlier *verified* official imports used (`metadata.keaCollegeCode`). The printed
     college name must also agree; otherwise the row goes to review. (Several CareerCompass `E…` IDs are
     not the 2026 KEA codes, e.g. KEA E152 is SDM Institute of Technology, not Atria.)
   - **Branch**: the 2026 KEA PDFs print names only. A name maps to an official KEA course code only via
     `kcet-branch-aliases.ts` (each entry cites the KEA 2023 code + abbreviation it rests on), then to the
     college's own course for that code. No fuzzy matching; unknown names need an exact course-name match.
   - **Category**: stored exactly as printed (`1G`, `2AK`, `GMR`, `S1G` …) and validated against
     `cutoff-category-registry.ts` for that exam and year.
5. **Validate & preview**: every row is `valid`, `unmatched_college`, `unmatched_branch`,
   `unmatched_category`, `duplicate` or `suspicious`. Duplicates are checked on
   exam + year + round + college + branch + category + quota against stored records (any status) and
   inside the PDF. `--` cells are "no allotment" and are counted, not stored.
6. **Review**: map a college or branch (saved in `cutoffmappingaliases` with who/when and reused by later
   imports), key a branch with no course record by its official KEA course ID (`<collegeId>-<code>`, the
   convention existing KCET history uses), approve values checked against the PDF, or exclude rows.
   Colleges and course records are never created here.
7. **Confirm** (`POST …/:importId/confirm`) inserts only importable rows as `source: official`,
   `status: verified`, with `quota`, `counsellingAuthority` and source PDF / page / row / exact printed
   rank in `metadata`. Stored records are never overwritten; an approved conflict is queued in
   Cutoffs › Conflicts. Each confirmation also writes a `cutoffimportlogs` entry, so Import History's
   rollback works.
8. **Report**: `GET …/:importId/report?format=json|csv` — extracted, matched, imported, needs review,
   duplicates, invalid, skipped, failed, plus source details and the open review groups.

Round-wise browsing: `/admin/cutoffs/records` (`GET /admin/cutoffs/records`, `…/records/facets`).
College Prediction offers the verified lists from `GET /cutoffs/coverage` (one per year + round + quota)
and compares KCET ranks only within the selected list.

## KEA UGCET-2026 Round 2 (Rest of Karnataka) — first import, 2026-11-09

`e 2026 2nd round .pdf`, 70 pages, SHA-256 `0e50e519…cbd02`, import `PDF_20261109073012_4ea8d4`
on the `career-compass-audit` database.

- Extracted 242 college tables, 1,673 course rows, 16,025 published ranks (45,876 `--` cells); no layout
  issues; 5 values wrapped inside their cells (all checked against the page images).
- Imported **11,922** records; 4,103 rows remain in review: 48 college codes (2,161 rows: code not in
  CareerCompass or printed name disagrees), 148 branch groups (1,352 rows), 590 rows where KEA lists one
  college under two codes (e.g. BMS College of Engineering as E003 and E048) with different ranks for the
  same course — the cutoff key (college + course + category + quota) cannot hold both, so neither is
  imported until an admin decides.
- Spot check of 40 printed values across pages 1, 2, 3, 6, 26, 30 and 70: 40/40 extracted exactly;
  35 imported with the exact rank, college, branch, category, round, quota and page; 5 correctly held.

## KEA UGCET-2026 Round 2 (371(j) Kalyana Karnataka) — 2026-11-09

`e 2026 2nd round hk.pdf`, 66 pages, SHA-256 `d08ca8ed…20fb8`, import `PDF_20261109081609_147e96`.
This list publishes KEA's 371(j) columns (`1H`, `1KH`, `2AH`, `GMH`, `S1H`, `STRH` …, 34 in all); the
category registry accepts them only in Kalyana Karnataka lists (and the general columns only outside them),
and College Prediction maps a student's category to the `H` column when that quota is selected.

- Extracted 242 tables, 1,673 course rows, 3,706 published ranks (53,176 `--` cells); 1 wrapped value
  (checked against page 26).
- Imported **2,827** records (quota `Kalyana Karnataka`); 879 rows remain in review: 486 college rows
  (41 codes), 307 branch rows, 86 dual-code rows. One more college mapping was confirmed: KEA E108
  "Sapthagiri NPS University" = CareerCompass E108 Sapthagiri College of Engineering (same code and campus).
- Spot check of 40 printed values on pages 1, 2 and 26: 40/40 imported exactly. Re-uploading the same file
  flags all 2,827 as already stored.

## KEA UGCET-2026 Round 2 B-Pharma (Rest of Karnataka and Kalyana Karnataka) — 2026-11-09

`bfarma 26 2nd round .pdf` (import `PDF_20261109091414_02ee37`) and `bfarma 26 2nd r hk.pdf`
(`PDF_20261109091414_2a3480`), 8 pages each, "CUT-OFF RANKS FOR B-Pharma". The importer reads this as
stream **Pharmacy**; "B-Pharma" maps only to a college's "Bachelor of Pharmacy" course (never lateral entry or
Pharm-D). Records carry `metadata.stream` / `metadata.programme`; College Prediction compares a discipline only
with its own stream and programme, and `/cutoffs/coverage` lists streams separately.

- Rest of Karnataka: 148 colleges, 1,390 ranks; **1,094 imported**, 296 held (colleges not in CareerCompass).
- Kalyana Karnataka: 148 colleges, 423 ranks; **361 imported**, 62 held (same reason).
- College mappings confirmed: B019, B021, B072, B077 (same code, spelling variants), B012 → Dayananda Sagar
  University (E240), B030 → M.S. Ramaiah University of Applied Sciences (E235), B133 → Amity University (E302),
  B086 → Dhanvantri College of Pharmacy (B122). One wrapped value (B080 GM 115104.75) checked against page 4.
- Spot check of 40 printed values (RK pages 1, 2, 4; KK page 1): 39 imported exactly, 1 correctly held.

## KEA UGCET-2026 Round 2 B.Sc AHS (Rest of Karnataka and Kalyana Karnataka) — 2026-11-09

`bs 26 2nd r.pdf` (import `PDF_20261109124413_9c10ac`, 34 pages) and `bs 26 2nd r hk.pdf`
(`PDF_20261109124414_e3ea8d`, 33 pages), "CUT-OFF RANKS FOR B.Sc. AHS": 268 colleges (KEA codes X…), 1,156
programme rows each; 2,719 and 366 published ranks. Read as stream **AlliedHealth**; KEA's abbreviated
programme names map only to word-for-word equivalents (e.g. "B.Sc Medical Lab. Tech." = "BSc Medical Laboratory
Technology").

- CareerCompass has no college with a KEA X-code, and only 3 of the 268 printed colleges exist with allied-health
  course records: X124 Father Muller (Kankanady) → L007, X181 KVG (Sullia) → L008, X504 Adichunchanagiri → L011.
- Imported **13** records (12 RK, 1 KK), each checked against its page. Held: 3,019 rows from 265 colleges not in
  CareerCompass, and 53 rows for programmes those 3 colleges have no course record for.
- These records are not yet reachable from College Prediction: KCET's discipline list has no allied-health option.

## KEA UGCET-2026 Round 2 Pharm-D (Rest of Karnataka and Kalyana Karnataka) — 2026-11-09

`df 26 2nd r .pdf` (import `PDF_20261109125501_4fb20f`) and `df 26 2nd r hk.pdf` (`PDF_20261109125502_3e6cee`),
3 pages each, "CUT-OFF RANKS FOR Pharm-D": 43 colleges, 190 and 61 published ranks.

- "Pharma-D" maps to a college's Doctor of Pharmacy course. Where the college has no such record (35 colleges),
  the rows are keyed by the catalogue's existing convention `<collegeId>-PHARMD` (all 9 existing Doctor of Pharmacy
  records use it), only when no Pharm-D-like course exists at that college.
- Imported **185** (RK) and **60** (KK). Held: B090 Harsha College of Pharmacy (not in CareerCompass), 5 + 1 rows.
- Spot check of 39 printed values on page 1 of each list: 39/39 imported exactly.

## KEA UGCET-2026 Round 2 BPT (Rest of Karnataka and Kalyana Karnataka) — 2026-11-09

`phy 26 2nd r.pdf` (import `PDF_20261109130344_5df2de`) and `phy 26 2nd r hk.pdf` (`PDF_20261109130344_f3b912`),
11 pages each, "CUT-OFF RANKS FOR BPT": 176 colleges (KEA codes C…), 1,010 and 269 published ranks. Read as stream
**Physiotherapy**; "Bachelor of Physiotherapy" maps to the college's BPT course.

- CareerCompass has 15 physiotherapy colleges (internal codes P…); 6 are in this list with the same name and address:
  C012 → P006 Father Muller, C019 → P002 JSS, C026 → P007 KVG, C044 → P015 Sapthagiri, C067 → P012 Rajarajeswari,
  C076 → P008 Vydehi.
- Imported **50** (RK) and **9** (KK); every value cross-checked against the PDF text layer (59/59).
- Held: 170 colleges not in CareerCompass, plus C111 BGS Vijnatham (CareerCompass address B.G. Nagara vs KEA Nagarur),
  C028 M S Ramaiah Medical College (Dept. of Physiotherapy) and C236 Srinivasa University (different campus).
- No KCET discipline option for physiotherapy exists in College Prediction yet.

## KEA UGCET-2026 Round 2 Agriculture (Pract.) and Food Sci (Pract.) — 2026-11-09

`ag p 26 2nd r.pdf` / `ag p 26 2nd r hk.pdf` (imports `PDF_20261109132939_19fc73` / `_721417`) and
`fd 26 2nd r .pdf` / `fd 26 2nd r hk.pdf` (`PDF_20261109132939_8acc7d` / `_b012a4`).

- "(Pract.)" lists are the agriculturist (practical examination) quota, a separate seat pool, so records are stored
  with quota "Rest of Karnataka – Agriculturist (Practical)" / "Kalyana Karnataka – Agriculturist (Practical)"
  (categories still validated against that seat type's columns). College Prediction's "(Practical)" disciplines
  compare only with these lists.
- Confirmed college mappings are now scoped by stream (`cutoffmappingaliases.stream`): KEA reuses code letters
  across streams (agriculture P001–P015 vs CareerCompass physiotherapy P001–P015; food-science R-codes vs nursing).
  Existing 267 mappings were backfilled from their own import's stream; re-matching earlier imports was unchanged.
- Agriculture: 40 colleges (KEA P001–P045), 596 / 195 ranks. 29 colleges mapped by name and town to CareerCompass
  A001–A031 (numbering diverges after P020). Imported **397** (RK) and **144** (KK); 541/541 cross-checked against
  the text layer. Held: 9 colleges not in CareerCompass (P017, P028, P037–P042) and 3 printed without a name
  (P043–P045); programmes the colleges have no course record for (Natural Farming, B.Tech Biotechnology, Food
  Nutrition & Dietetics, Forestry at GKVK, Agriculture at Hiriyur).
- Food Science: 9 colleges, 93 / 20 ranks; **0 imported** — 5 colleges are not in CareerCompass and the 4 that are
  (A001, A003, A016, A020) have no B.Tech Food Technology / Ag. Business Management course records.

## KEA UGCET-2026 Round 3 BPT (Rest of Karnataka and Kalyana Karnataka) — 2026-11-09

`PROF_CODE_C_R_04092026english.pdf` (import `PDF_20261109134231_828428`, SHA-256 `5665b9f0…3de46`) and
`PROF_CODE_C_H_04092026english.pdf` (`PDF_20261109134233_5e1175`, SHA-256 `ef921172…4698c`), 11 pages each,
"UGCET-2026 THIRD ROUND PROVISIONAL ALLOTMENT CUT-OFF RANKS FOR BPT", generated 04-09-2026. 176 colleges per list;
990 (RK, 37 columns) and 213 (KK, 34 columns) published ranks, 1 wrapped value each (C098 2BG 101633.75, C045 GMH
151173.75; both colleges held).

- Imported **65** (RK) and **10** (KK), round 3, all checked against the page images and the stored records.
- New college mapping: C043 S.D.M College of Physiotherapy (Dhavalanagar, Sattur, Dharwad) → P013 SDM College of
  Physiotherapy (official site: Manjushree Nagar, Sattur, Dharwad 580009). Round 2's C043 rows were imported before
  this mapping existed and are still held.
- Held: 925 RK / 203 KK rows. 162 / 107 college codes are not in CareerCompass. Four were held as ambiguous: C028
  M S Ramaiah Medical College (Dept. of Physiotherapy) vs P003; C111 BGS Vijnatham (Nagarur) and C188 Adichunchanagiri
  Institute of Medical Sciences (B.G. Nagar) vs P009 (whose name matches C111 but whose town matches C188); C236
  Srinivasa University (Mukka) vs P010 (different campus).

## KEA UGCET-2026 Round 3 Nursing (Rest of Karnataka and Kalyana Karnataka) — 2026-11-09

`PROF_CODE_G_R_04092026english.pdf` (import `PDF_20261109141445_913515`, 49 pages) and
`PROF_CODE_G_H_04092026english.pdf` (`PDF_20261109141448_33132d`, 45 pages), "CUT-OFF RANKS FOR Nursing". The importer
now reads these as stream **Nursing**. Each college prints a "BS.c Nursing Govt" row and usually a "BS.c Nursing
Private" row. Both map to the college's B.Sc Nursing course, because their categories never overlap (GMP / OPN sit
only in the private row, as they do in the engineering lists), and `metadata.keaCourseName` keeps the printed row.
674 colleges and 1,298 course rows per list; 3,809 (RK) and 863 (KK) published ranks.

- Every value was cross-checked against an independent `pdftotext -layout` parse (same row and value counts). The only
  differences were 4 wrapped cells, checked against the page images and approved: G366 GM 208946.25 (p19),
  G858 1R 167327.25 (p40), G911 S2R 145354.75 (p44), KK G825 3BH 189788.75 (p35).
- Imported **3,341** (RK) and **707** (KK), round 3.
- College mappings confirmed (stream Nursing): G011 → R007 Father Muller and G097 → R011 Vydehi (both records
  already list these KEA codes as merged seat-matrix codes), G948 "Yenepoya Deemed University" → Yenepoya Nursing
  College, G649 "PES University" → PESU Institute of Nursing. G375, G911 and G948 each have two identical B.Sc Nursing
  course records; their rows are keyed to the `G###-BSC-NURSING` record that the other 645 nursing colleges use.
- 13 CareerCompass nursing colleges carry truncated names from the 2025-26 seat-matrix CSV, though their addresses
  match the PDF: G370, G382, G448, G468, G472, G501, G503, G738, G858, G859, G885, G891, G892. Their rows were imported;
  the names should be corrected from the KEA headings.
- Held: RK 468 / KK 156 rows. Of these, 361 / 131 come from colleges not in CareerCompass (45 / 24 codes). 103 / 24
  sit under codes whose CareerCompass record names a different college or is unusable: G279, G280, G474, G642 (other
  college names), G261 and G650 ("NT", wrong town), G429 (address fragment with another PIN) and G912 (Madhusudan
  Sai vs Sathya Sai). G913 is printed without a name (2 / 1 rows). G228 was excluded (2 RK rows): CareerCompass has
  "Sharadadevi College of Nursing" and KEA prints "Aurel College of Nursing" at the same address.
- Round 2 Nursing was first loaded into `career-compass-dev` by `scripts/import_nursing_kcet_2026_r2*.js`, keyed by
  KEA code rather than college id. It has since been imported into the audit database through this workflow (next section).

## KEA UGCET-2026 Round 3 Food Sci (Theory) (Rest of Karnataka and Kalyana Karnataka) — 2026-11-09

`PROF_CODE_F_R_04092026english.pdf` (`PDF_20261109141124_b3ab25`) and `PROF_CODE_F_H_04092026english.pdf`
(`PDF_20261109141127_9ece19`), 1 page each: 9 colleges (KEA F-codes), 84 and 19 published ranks, all matching the
`pdftotext` cross-check. **0 imported.** F003, F005, F006 and F007 are mapped to A003, A001, A020 and A016 (the same
colleges as the Practical list's R003/R005/R006/R007). None of them has a course record for B.Tech Food Technology or
B.Sc (Hons) Ag. Business Management (43 / 6 rows). F001, F002, F004, F027 and F038 are not in CareerCompass (41 / 13 rows).

## KEA UGCET-2026 Round 2 Nursing (Rest of Karnataka and Kalyana Karnataka) — 2026-11-09

`data/kcet-sources/UGCET_2026_NURSING_ROUND2_CUTOFF.pdf` (import `PDF_20261109142436_f6429a`, 50 pages) and
`UGCET_2026_NURSING_ROUND2_HK_CUTOFF.pdf` (`PDF_20261109142440_d7f344`, 46 pages), "SECOND ROUND … FOR Nursing",
generated 23-08-2026. 674 colleges and 1,347 course rows per list; 4,721 (RK) and 1,099 (KK) published ranks. Every value
matched the independent `pdftotext` parse except 3 wrapped cells, checked against the page images and approved:
G062 1G 167327.25 (p5), G911 S2R 145354.75 (p44), KK G825 3BH 189788.75 (p35).

- Imported **4,169** (RK) and **915** (KK), round 2, across 619 colleges. The Round 3 Nursing mappings (G011, G097, G948,
  G649 and the G375 / G911 / G948 course choice) were reused unchanged.
- Held: RK 552 / KK 184 rows. Of these, 432 / 154 come from colleges not in CareerCompass (45 / 34 codes). 111 / 28 sit
  under the same conflicting codes as Round 3 (G261, G279, G280, G429, G474, G642, G650, G912). G913 is printed without
  a name (2 / 1 rows). G228 (Aurel vs Sharadadevi) was excluded (7 / 1 rows).
- The older `career-compass-dev` copy of Round 2 (from the ad-hoc script) was left untouched.

## KEA UGCET-2026 Round 3 Agriculture (Pract.) and Veter Sci (Pract.) — 2026-11-09

`PROF_CODE_P_R_04092026english.pdf` / `PROF_CODE_P_H_04092026english.pdf` (imports `PDF_20261109142840_c7027e` /
`PDF_20261109142843_043074`, 3 pages each) and `PROF_CODE_Q_R_04092026english.pdf` / `PROF_CODE_Q_H_04092026english.pdf`
(`PDF_20261109143005_019d73` / `PDF_20261109143007_af10cb`, 1 page each), generated 04-09-2026. All four are "(Pract.)"
lists, stored in the "… – Agriculturist (Practical)" quotas. Every value matched an independent `pdftotext` parse (no
wrapped cells).

- The importer now reads "Veter Sci" / "Veterinary" / "B.V.Sc" titles as stream **Veterinary**. "B.V.Sc and A.H" maps to
  the college's Bachelor of Veterinary Science and Animal Husbandry course. KEA Q001–Q006 are mapped by name and town to
  CareerCompass V001–V006 (Hebbal, Bidar, Shivamogga, Hassan, Gadag, Athani).
- Agriculture: 40 colleges, 53 programme rows, 600 / 192 ranks. **397** (RK) and **144** (KK) imported through the Round 2
  mappings (29 colleges). The values are a new list: 329 / 104 comparable values differ from Round 2. Held (203 / 48 rows):
  P017, P028 and P037–P042 are not in CareerCompass (92 / 34). P043–P045 are printed without a name (20 / 3). Programmes
  with no course record (91 / 11): Natural Farming (P001, P002, P006), B.Tech Biotechnology (P001, P003), Food Nutrition &
  Dietetics and Forestry at P001 GKVK, and B.Sc (Hons) Agriculture at P014 Hiriyur.
- Veterinary: 6 colleges, 70 / 18 ranks, **all imported**.

## KEA UGCET-2026 Round 3 Food Sci (Pract.) (Rest of Karnataka and Kalyana Karnataka) — 2026-11-09

`PROF_CODE_R_R_04092026english.pdf` (`PDF_20261109144036_634aa9`) and `PROF_CODE_R_H_04092026english.pdf`
(`PDF_20261109144038_0b4afc`), 1 page each: the same 9 colleges as the Food Sci (Theory) list, under R-codes, with 89 and
18 published ranks (identical to the `pdftotext` parse). **0 imported**, so both stay in preview. R003, R005, R006 and R007
resolve through the Round 2 mappings to A003, A001, A020 and A016, which have no B.Tech Food Technology or Ag. Business
Management course record (47 / 6 rows). R001, R002 and R004 share codes with CareerCompass nursing colleges, and the name
guard blocks those. Together with R027 and R038 they are not in CareerCompass (42 / 12 rows).
`PROF_CODE_Q_*_04092026english.pdf` was supplied again in the same batch. It is byte-identical (same SHA-256) to the
Veterinary (Pract.) lists already imported, so it was not re-uploaded.

## KEA UGCET-2026 Round 3 Veter Sci (Theory) and Agricultural Engineering (Pract.) — 2026-11-09

`PROF_CODE_V_R_04092026english.pdf` / `PROF_CODE_V_H_04092026english.pdf`, 1 page each: 6 veterinary colleges, 69 / 19
published ranks, stored in the regular Rest of Karnataka / Kalyana Karnataka quotas (stream Veterinary). KEA V001–V006 are
CareerCompass's own V-codes. V003 needed a confirmed mapping because KEA prints "Shimoga" and CareerCompass "Shivamogga".
**All 88 imported**, identical to the `pdftotext` parse.

- The first attempt (imports `PDF_20261109144333_319c5c` / `PDF_20261109144335_da8634`) stored only 3 KK values. The
  `career-compass-audit` cutoffs collection still carried the pre-8088c10 unique index
  `collegeId_1_courseId_1_examCode_1_category_1_year_-1_round_1`, which has no quota. It rejected 85 Theory values whose
  key matched the Round 3 Veterinary (Practical) records (same college, course, category and round, different quota).
  `scripts/migrate_neet_cutoff_dimensions.js` was then run against the audit database. It drops that index and keeps the
  schema's `college_exam_authority_quota_category_history_unique` (quota-inclusive). The files were re-uploaded as
  `PDF_20261109144639_76e146` / `PDF_20261109144641_feaeda`, which imported the remaining 69 + 16 (the 3 already stored
  were skipped as duplicates). `career-compass-dev` still has the old index.
- `PROF_CODE_T_R/T_H_04092026english.pdf` ("Agricultural Engineering(Pract.)", 1 page each, 19 / 14 ranks): T001 College of
  Agricultural Engineering, GKVK and T025 College of Agricultural Engineering, Raichur are not in CareerCompass. The
  importer has no Agricultural Engineering stream (an upload would fall back to engineering handling), so the files were
  read with `pdftotext` and not uploaded.

## KEA UGCET-2026 Round 3 Naturopathy & Yoga (Rest of Karnataka, Kalyana Karnataka, special categories) — 2026-11-09

`PROF_CODE_Y_R_04092026english.pdf` (`PDF_20261109145036_a4b335`), `PROF_CODE_Y_H_04092026english.pdf`
(`PDF_20261109145038_192777`) and `PROF_CODE_Y_SPL_04092026english.pdf` (`PDF_20261109145041_5260cf`), 2 pages each:
18 colleges (KEA Y-codes), 35 programme rows, 117 / 24 / 8 published ranks, all identical to the `pdftotext` parse.

- The importer now reads "Naturopathy & Yoga" / "BNYS" titles as stream **Naturopathy**. Each college prints a "BNYS" row
  and usually a "BNYS-Priv" row. The private row carries only OPN, so both map to the college's Bachelor of Naturopathy
  and Yogic Sciences course (like nursing's Govt / Private rows), and `metadata.keaCourseName` keeps the printed row.
- College mappings confirmed (stream Naturopathy, name and town): Y911→N008, Y912→N001, Y914→N004, Y915→N014,
  Y916→N010, Y917→N015, Y918→N003, Y919→N009, Y920→N007, Y921→N016, Y922→N006, Y923→N005, Y924→N012, Y925→N011.
- Imported **106** (RK) and **19** (KK). Held: Y926 (Lingasugur), Y927 (BVVS Bagalkote), Y928 (Himadri Kalaburagi) and
  Y929 (Susheeladevi Jagadal) are not in CareerCompass (11 / 5 rows).
- The special-category list (columns AGL, CAP, D, DK, MA, MC…, NCC, PH, SCG, SNQ, SPO, XCP, XD) prints no seat type, and
  CareerCompass has no quota or category definitions for these columns. Its import is blocked ("seat type / quota could
  not be read") and stays in preview. The 8 ranks held there are Y911 PH 183804, Y912 XD 103220, Y914 NCC 203657 and
  XD 53122, and SCG at Y918 153248, Y923 181074, Y924 79906 and Y927 208765.

## KEA UGCET-2026 Round 1 — bulk folder import (`kea/26 1st/`, 26 PDFs) — 2026-11-10

26 PDFs, no subfolders, 340 pages, all generated 15-07-2026. KEA's first-round lists print **no round** ("UGCET-2026
ALLOTMENT CUT-OFF RANKS FOR …"), so every upload passed exam KCET, year 2026 and round 1 as admin-entered values. The
importer records "round is not printed in the PDF; using the value you entered" and would block a PDF that printed a
different round. Imports `PDF_20261109184309_bfdbfd` … `PDF_20261109184407_d29a2c` (one per PDF, 22 uploaded).

- Every value of all 26 PDFs was compared with an independent `pdftotext -layout` parse, keyed by table, row and column.
  Row and value counts are identical. 27 wrapped cells (`pdftotext` drops the last digit onto the next line) were
  confirmed by that continuation line, and the 19 importable ones were approved.
- The importer now also reads "Agri(BSc)(Theory)" as Agriculture (regular quota). KEA numbers colleges identically in
  the Theory (N) and Practical (P) lists (31 headings identical, 5 spelling variants), so N001–N035 were mapped to the
  same 29 colleges as the confirmed P-codes. KEA's N-codes collide with CareerCompass's BNYS N-codes; the name guard
  blocks those.
- Engineering: the official-code bulk step applied nothing. All 46 branch groups were skipped because the colleges have
  course records without a verified KEA code. The held sets (47 college codes, 18 dual-code colleges, 105 unverified or
  degree-mismatch branch groups) equal Round 2's, plus one new unverified branch (E037 "LIFE STYLE AND ACCESSORY DESIGN").
- Nursing: no held code or matched college that earlier rounds had not reviewed. G228 (Aurel vs Sharadadevi) excluded.

| List | Extracted | Imported | Held |
|---|---|---|---|
| Engineering RK / KK | 20,978 / 5,129 | 15,416 / 3,816 | 5,562 / 1,313 |
| Nursing RK / KK | 5,200 / 1,184 | 4,640 / 996 | 560 / 188 |
| B.Sc AHS RK / KK | 3,031 / 510 | 13 / 2 | 3,018 / 508 |
| BPT RK / KK | 1,003 / 276 | 65 / 11 | 938 / 265 |
| Agri (BSc)(Theory) RK / KK | 567 / 191 | 402 / 146 | 165 / 45 |
| Agriculture (Pract.) RK / KK | 559 / 191 | 397 / 144 | 162 / 47 |
| Naturopathy & Yoga RK / KK | 128 / 40 | 115 / 25 | 13 / 15 |
| Veter Sci (Theory) RK / KK | 69 / 19 | 69 / 19 | 0 |
| Veter Sci (Pract.) RK / KK | 70 / 18 | 70 / 18 | 0 |
| Food Sci (Theory) RK / KK | 92 / 22 | 0 | 92 / 22 |
| Food Sci (Pract.) RK / KK | 85 / 18 | 0 | 85 / 18 |
| Agricultural Engineering (Theory, Pract.) | 66 | 0 (not uploaded) | 66 |
| **Total** | **39,446** | **26,364** | **13,082** |

Held by reason:

| Reason | Rows |
|---|---|
| College not in CareerCompass (including the Agricultural Engineering colleges S001/S025/T001/T025) | 7,347 |
| Code linked to a different or unusable CareerCompass record | 2,227 |
| Branch name without a verified KEA code | 1,328 |
| Programme without a course record at the college | 1,030 |
| Dual-code engineering colleges | 852 |
| B.Tech vs B.E. mismatch | 192 |
| Historical code only | 97 |
| G228 excluded | 9 |

College Prediction (`/cutoffs/coverage`, `POST /predictions/colleges` on `api-audit`) now lists and returns KCET 2026
Round 1 for Engineering, Nursing, BNYS, Agriculture, Veterinary and both Practical quotas. Each result's `cutoffBasis`
names the Round 1 source PDF. Coverage omits lists below its size threshold (KK BPT 11, KK Veterinary 19 / 18, AHS
13 / 2), as it already did for Round 2. College Prediction has no BPT or AHS discipline.

## Held-row corrections for 2026 Rounds 1–3 — 2026-11-10

Decisions approved by the user: create missing colleges as minimal unverified profiles, map or create missing courses,
store dual-code engineering colleges as separate seat pools, and move MIT Thandavapura's records off MIT Mysore. Backup
of `colleges`, `cutoffs`, `cutoffmappingaliases`, `cutoffpdfimports` and `cutoffpdfimportrows` taken first
(scratchpad `backup-20261110`).

- **Colleges created: 488** (`metadata.dataVersion: '2026-27'`, `isVerified: false`, the KEA heading kept in
  `aliasNames` and `metadata.dataSources`, intake left null): 230 Allied Health, 160 BPT, 45 nursing, 35 engineering
  (including E258K MIT Thandavapura), 14 farm-science (A032–A045, incl. 2 agricultural-engineering colleges), 4 BNYS.
  Where the KEA code is a free CareerCompass ID it is the `collegeId` (C…, X…, Y…, G…, some E…); otherwise a `K`
  suffix (E087K, E152K, …) or the A-series is used, with a stream-scoped mapping from the KEA code.
- **Mapped to existing colleges (51):** e.g. renamed E046 (SLN → Sir M Visvesvaraya, Raichur) and E081 (HMSIT →
  Sri Siddhartha School of Engineering), confirmed against the 2023 KEA lists; E091→E089, E146→E320, E165→E321,
  E193→E316, E178 (NIE North Campus), E283 (University of Mysore), E158→E258 (MIT Mysore, Belawadi); C111→P009;
  G151→R002, G989→R005; Allied Health / BPT / nursing programmes of medical colleges and universities attached to
  their existing record (BMCRI, MMCRI, SIMS, BIMS, KIMS/KMCRI, RV University, Presidency, REVA, …).
- **Repaired:** G261, G650, G429 (truncated names "NT" / address fragment) renamed from the KEA headings.
- **Dual-code colleges:** the second KEA code (E048, E056, E057, E284, E058, E047, E049, E059, E066, E309, E060, E321,
  E315) gets labelled seat-pool courses, e.g. "Mechanical Engineering (KEA E056)".
- **MIT Mysore / Thandavapura:** 349 records under KEA E258 (2026 R1/R2 and KCET 2023) moved to E258K with
  `metadata.movedFrom`; KEA E158 rows now import to MIT Mysore (E258).
- **Courses created: 1,752** and 1,831 branch mappings. 26 engineering groups map to existing courses that are the
  same programme (B.Tech printed for universities listed as B.E., IoT/Cyber Security and similar wording); a loose
  match is used only when no other printed programme already uses that course.
- **Agricultural Engineering** lists (Round 1 theory and practical, Round 3 practical) now import as their own
  stream; KEA prints the programme as "AGRICULTURE", stored as "B.Tech (Agricultural Engineering)".
- **Result:** all 48 affected imports revalidated and confirmed. **25,452 records added** (Round 1 13,042, Round 2
  10,204, Round 3 2,206; Engineering 11,743, Allied Health 6,598, BPT 3,500, Nursing 2,046, Agriculture 882, Food
  Science 540, Agricultural Engineering 99, BNYS 44), with 0 failures. Every record matches its import row and an
  independent `pdftotext` parse of the stored PDF. 16 wrapped cells were confirmed from their continuation lines.
  There are no duplicate keys, KCET 2023 and COMEDK are unchanged, and the total went from 84,412 to 109,864.
- **Still held (152 rows):** C028 (Ramaiah physiotherapy may duplicate P003, 51), G912 (Sathya Sai vs Madhusudan Sai,
  37), G228 (Aurel vs Sharadadevi, excluded, 19), G913 and P043–P045 printed without a college name (44), and one E031
  BEC CSE GM value that conflicts with a stored manual admin entry (GM 12000, no quota). Pharmacy Round 2 (364 rows)
  and the Naturopathy special-category list were outside this correction.
- **Course records for official-code IDs (2026-11-10, approved):** 285 course records created for the course IDs that
  KCET 2026 records used without a course record. 250 are engineering branches (official KEA name; "B.Tech" where KEA
  prints that prefix, else "B.E.") and 35 are Pharm-D ("Doctor of Pharmacy", 6 years). Every KCET 2026 record now has a
  course record. Not covered: 3,028 KCET 2023 records with 2023-style IDs (e.g. "CK Civil Engg") and 1,553 COMEDK 2024
  records that use course IDs without a college prefix ("CS", "EC").

## KEA UGCET-2025 Round 1 — bulk folder import (`kea/25 1st/`, 34 PDFs) — 2026-11-10

34 PDFs, no subfolders, 488 pages, generated 31-07/01-08-2025. The titles ("UGCET-2025 PROVISIONAL ALLOTMENT CUT-OFF
RANKS FOR …") print no round, so every upload passed exam KCET, year 2025 and round 1 as admin-entered values.
Imports `PDF_20261109195114_a10521` … `PDF_20261109195240_c43254`.

- **2025 layout:** college headings print the code in brackets ("College: (E001)Name"); the heading pattern now
  accepts both forms. There are 24 category columns (SC instead of S1–S4), which the category registry already accepts.
- **Titles that do not match the table content:** "BPO" lists B.Sc Optometry and "Medical Record Technology" lists
  Hospital Administration and Public Health (both read as Allied Health, codes O… / Z… = the X code with the same
  number). "Sericulture(Theory./Pract.)" lists the two Colleges of Agricultural Engineering with the programme
  "AGRICULTURE", as KEA's 2026 S/T lists do. The importer cannot read a stream from "Sericulture", so the upload used
  an admin-entered stream (AgriculturalEngineering); the PDF title is recorded in the import warnings. An admin stream
  is used only when the title names no recognised stream.
- **Architecture** is now a supported stream: KEA A-codes match CareerCompass E-codes by number, "ARCHITECTURE" maps
  to the college's B.Arch course, and College Prediction's "NATA (Architecture)" option returns the 2025 list.
- **KEA reassigns codes between years.** In 2025, G279/G280/G474/G642 are G.J. Surya, MES, Crescent and SASSB (the
  existing CareerCompass records), whereas the 2026 codes belong to other colleges. Mapping records now take an
  optional `years` list: those four 2026 mappings are limited to 2026, and every mapping created for 2025 (O/Z/H/A
  codes, new colleges) is limited to 2025. KEA 2025 B122 is Dhanvantri College of Pharmacy, Chikkabanavara (new
  B122K), not the Aland college (CareerCompass B122, KEA B086), even though the names are identical.
- Every 2026 mapping was re-checked against the 2025 headings. Apart from the five above, the differences are
  spelling or renames of the same institution: VIMS → BMCRC Ballari, HNNCE, SJMIT, Sharadadevi (G228, printed as
  Aurel in 2026).
- **Created:** 43 colleges (29 B-Pharma incl. Harsha B090/H090, 9 Allied Health incl. three eye/optometry institutes,
  3 architecture schools, 2 BPT) and 91 courses. Mapped: 120 college codes (year-scoped), 98 branch groups.
- **Result:** 35,349 published ranks extracted; **35,336 imported** (33 imports, 0 failures). Every record matches its
  import row and an independent `pdftotext` parse; 54 wrapped / 3–4-decimal values were confirmed from the PDF text.
  KCET 2026, 2023 and COMEDK counts are unchanged, and the total went from 109,864 to 145,200. Held: C028 (13 rows,
  Ramaiah physiotherapy identity unconfirmed). College Prediction's coverage lists 19 KCET 2025 Round 1 lists next to
  the 2026 ones, and each prediction's `cutoffBasis` names the 2025 or 2026 source PDF it used.

## KEA UGCET-2025 Round 2 — bulk folder import (`kea/25 2nd/`, 36 PDFs) — 2026-11-10

36 PDFs, no subfolders, 520 pages, generated 30-08-2025. Titles read "UGCET-2025 SESSION-2 ALLOTMENT CUT-OFF RANKS
FOR …". The importer does not read "SESSION-2" as a round, so every upload passed exam KCET, year 2025 and round 2
as admin-entered values. Imports `PDF_20261109201312_be7496` … `PDF_20261109201442_34e053`.

- **Layout:** headings are back to "College: E001 Name". Rest of Karnataka tables have 28 category columns (adds GMP,
  NRI, OPN, OTH) and Kalyana Karnataka tables have 25 (adds GMPH); all are in the category registry. S/T are titled
  "Agricultural Engineering", so no admin stream was needed. The Naturopathy (Y) list is new for 2025.
- **Architecture uses E-codes in Round 2** (Round 1 used A-codes with the same numbers). Every E-code that matches
  by number resolved to the same college as its Round 1 A-code. Two 2025-only mappings were added: E215 → A215
  (BMS School of Architecture, Yelahanka) and E276 → A276 (Dayananda Sagar College of Architecture). PES University
  (E009), DSATM (E212, CareerCompass E158) and REVA University (E232) print ARCHITECTURE for the first time, so
  each got a `<collegeId>-BARCH` course.
- **Other 2025-only mappings:** O475 → M067 (Subbaiah) and the Z codes Z107/Z122/Z126/Z131/Z148/Z153/Z160/Z259/Z458
  → the colleges of their X twins (identical headings). G913 is printed with a name in 2025 Round 2 ("St.John's
  College of Nursing, Sarjapur Road") → R001. KEA E315 (VTU Gokak) prints a plain "ARTIFICIAL INTELLIGENCE" branch,
  stored as its own course `E317-U6A8EB`, not merged with the 2026 "CSE (AI)" course. SDM Dharwad's "B.Sc Medical
  Record Tech." got its own course `L013-MRT`.
- **Year safety:** all 1,431 college codes shared with Round 1 resolve to the same college as in Round 1, and the 78
  new codes agree with their printed headings.
- **Checking wrapped ranks:** KEA wraps some decimal ranks onto the next line ("150669." / "5"). A `pdftotext`
  cross-check that treats "150669." as a non-number drops the whole row, so the cross-check token pattern must
  accept a trailing dot.
- **Result:** 27,592 published ranks extracted; **27,579 imported** (35 imports, 0 failures, 0 conflicts; the
  Allied Health Z Kalyana Karnataka list has no ranks). All 27,592 extracted values match an independent `pdftotext`
  parse. 439 wrapped or high-precision values were confirmed from the continuation line before approval. Every
  stored record matches its import row, with no duplicate keys and no missing course records. Every other KCET year
  and round and COMEDK is unchanged (count and rank sum), and the total went from 145,200 to 172,779.
- **Held:** C028 (13 rows, Ramaiah physiotherapy identity unconfirmed, as in Round 1).
- **College Prediction:** coverage lists 20 KCET 2025 Round 2 lists (lists under 25 records are hidden from coverage
  by design but stored). Predictions with `cutoffYear 2025, cutoffRound 2` use the Round 2 PDFs, and each result's
  history shows 2025 and 2026 values with source file and page.

## KEA UGCET-2025 Round 3 — bulk folder import (`kea/25 3rd/`, 36 PDFs) — 2026-11-10

36 PDFs, no subfolders, 525 pages, generated 11-09-2025, titled "UGCET-2025 THIRD ROUND CUT-OFF RANKS FOR …". The
importer reads "THIRD ROUND" as round 3 itself, which agrees with the admin-entered round 3. Imports
`PDF_20261110035038_bab509` … `PDF_20261110035210_44f139` (36). The layout is the same as Round 2 (28 Rest of Karnataka / 25 Kalyana Karnataka columns).

- **Year safety:** all 1,484 college codes shared with 2025 Rounds 1–2 resolve to the same college as before. Every
  heading shared with Round 2 is identical.
- **New codes:** 21 codes are new to 2025. The 12 nursing codes, KLE Tenikolla (N037/P037) and the two allied
  health codes (X503, X504) match existing CareerCompass colleges. B160 Kushma (Hubballi), B162 MRN (Bagalkote),
  B163 Sri Eshwarammaji (Bangarapet) and B164 Reshmi (Kalaburagi) had no record, so minimal unverified profiles
  were created with B.Pharm courses (KEA uses the same codes in its 2026 Round 2 pharmacy list). UVCE (E001) prints
  ARCHITECTURE, so it got course `E001-BARCH`. VTU Gokak (E315) prints its AI branch as "Artificial Intelligence Engg",
  mapped to the Round 2 course `E317-U6A8EB` (same three-branch list).
- **Corrections:** G986 Bliss College of Nursing: city corrected from Mysuru (it had been read from "Mysore Road")
  to Ramanagara (Bidadi). The 43 profiles created during the 2025 Round 1 import said "UGCET-2026" in their
  description and source text; they now say UGCET-2025. Both corrections are recorded in `auditlogs`.
- **Result:** 21,502 published ranks extracted; **21,488 imported** (35 imports, 0 failures, 0 conflicts; the
  Medical Record Technology Kalyana Karnataka list has no ranks). All extracted values match an independent
  `pdftotext` parse. 400 wrapped or high-precision values were confirmed from the PDF text before approval. Every
  stored record matches its import row, with no duplicate keys and no missing course records. Every other KCET year
  and round and COMEDK is unchanged, and the total went from 172,779 to 194,267.
- **Held:** C028 (13 rows, Ramaiah physiotherapy identity unconfirmed) and B161 (1 row). B161 is printed as
  "MANONIDHI COLLEGE OF PHARMACY" with no address and with its own rank next to B158 "Manonidhi College of Pharmacy,
  Madhapura" in the same list. It may be a second seat pool or a different college, so it is not merged.
- **College Prediction:** coverage lists 20 KCET 2025 Round 3 lists across all 10 streams. Predictions with
  `cutoffYear 2025, cutoffRound 3` use the Round 3 PDFs.

## KEA UGCET-2024 Round 1 — bulk folder import (`kea/24 1st/`, 11 PDFs) — 2026-11-10

11 PDFs, no subfolders, 273 pages, printed 30-AUG-24: Engineering, Pharmacy, B.Sc Nursing (each GENERAL and HYD KAR),
"Agriculture & Farm Science" (regular and Practical, each GENERAL and HYD KAR), and one Nursing "Private(P), NRI(N),
Others(O)" list. Imports `PDF_20261110041846_aea24c` … `PDF_20261110041916_2159d2`.

**Importer support for the 2024 layout** (parser, metadata, mapper; tests in `test/unit/cutoff-pdf-kea-2024.spec.ts`):

- Headings are "1 E001 Name Town" (serial, code, name), not "College: E001 …"; header rows hold only category
  labels (no "Course Name"); every course row starts with KEA's course code ("CS Computers", "BP B.Pharma",
  "VS B.V.Sc and A.H"). The code is stored as `source.courseCode` and on the cutoff as `metadata.keaCourseCode`
  ("printed in this PDF"), and the mapper uses it rather than the abbreviated name. A code missing from
  `kcet-branch-aliases.ts` maps only to a course keyed `<college>-<code>`; it never falls back to a name lookup.
- The PDF draws neighbouring cells as one string. Six-digit ranks that touch print with no space
  ("124574123121"). Every cell prints a value or "--", and no rank exceeds six digits, so a longer digit run is
  split into six-digit ranks that fill consecutive columns. The split is accepted only if the last value lands
  in the column at the run's right edge; otherwise the row is flagged for review.
- The repeated title and print-time lines at the top of each page are skipped once the first table has started.
- Metadata: the title gives the stream ("ENGINEERING CUTOFF RANK …", "AGRICULTURE & FARM SCIENCE …"); "R1 ALLOTMENT"
  gives round 1; "( GENERAL )" → Rest of Karnataka; "( HYD KAR )" → Kalyana Karnataka; "(Practical - …)" →
  Agriculturist (Practical). In the private list, GMPH (a Kalyana Karnataka column) is stored under Kalyana
  Karnataka and the other columns under Rest of Karnataka (`effective.quotaByCategory`). MC and NC1–NC8 are not
  defined categories, so their values stay held.
- Stream per record: the single farm-science list follows the college-code letter, as later years split their lists
  (V → Veterinary, F → FoodScience, S → AgriculturalEngineering, N → Agriculture). Code AR in an engineering list
  maps to the college's B.Arch course and is stored as Architecture.
- The parser change reproduces all 21,502 values of the 2025 Round 3 PDFs exactly.
- Mapping records: the unique index allows one record per (exam, stream, kind, code, name). A mapping for
  another year with the same target extends that record's `years` list (B122 is now [2025, 2024]). A different
  target is reported and never overwritten.

**Mapping review (all 2024-only):**

- All 923 college codes that also appear in 2025 resolve to the same college as in 2025. 32 codes were mapped:
  - 16 older names or spellings of the same 2025 college under the same code, such as SJCE → JSS STU and
    Shimoga → Shivamogga.
  - KEA swapped B020 and B079 between 2024 and 2025.
  - B122 is the Chikkabanavara college.
  - S001 in the practical lists prints only Agricultural Engineering.
  - Eight nursing codes were matched by identical address.
- Created as minimal profiles:
  - Nursing: G202, G271, G284, G428, G563.
  - Mayur College of Pharmacy (B124), Bangalore College of Engineering and Technology (E088K) and College of
    Forestry, Iruvakki (A046).
  - Architecture: R R / Oxford / K S / Nitte Schools of Architecture (A230, A246, A250, A260).
  - Correction: G202 "St John Institute of Nursing, No 4 Papareddy Palya" was first mapped to G105 "New St John
    Institute of Nursing, No 6". KEA prints both in 2024, and the in-PDF duplicate check caught it, so G202 is now
    its own profile.
- Branches:
  - 116 groups map through cross-year evidence: the course carrying the same KEA code at that college in 2025/2026,
    and the dual-code "(KEA Exxx)" seat-pool courses.
  - 110 reviewed groups map by exact meaning or unique evidence. For example, "AM B Tech in AM" appears at six
    universities that each have exactly one B.Tech CSE (AI & ML) course, and GM University's L-codes are its seven
    "Computer Science (…)" programmes.
  - 16 course records were created for programmes the colleges had no record of, keyed by KEA's printed code.
    2024 EV (ECE VLSI) is kept apart from "Electronics Engineering (VLSI …)", a different KEA programme.
  - 19 course records were created for the new profiles.
  - 7 course records were created for course IDs that only the 2023 data used.

**Result:** 31,768 published ranks extracted; **31,535 imported** (0 failures, 0 conflicts). Every extracted value
matches an independent poppler (`pdftotext -bbox`) reader with its own column and run splitting. Every stored record
matches its import row, with no duplicate keys and no record missing a course record. Every other KCET year and round
and COMEDK is unchanged, and the total went from 194,267 to 225,802. College Prediction coverage lists 15 KCET 2024
lists, including Veterinary from the farm-science PDF and Architecture from the engineering PDF.

**Held (233):**
- Colleges:
  - B020 "H.K.E. Society's College of Pharmacy" (20). Resolved by the Round 2 import (see below).
  - G041 Keerthi and G572 R S College of Nursing (15). Each shares its exact address with a differently named
    existing college: G970 G. Ramakrishna and G964 Akash Global.
- Categories: MC / NC values in the private list (4).
- Branches: 13 abbreviation groups with no published expansion (194):
  - "EB EAT"
  - "CL B Tech in EO" at REVA, VIAT and VTU Belagavi
  - REVA's "MS" and "SS"
  - Presidency's "CG", "CI", "IY", "LC" and "CS NW"
  - Amity's "AIML" (two candidate courses)
  - Sharnbasva's "EN" (Environmental code vs the college's Energy Engineering)

## KEA UGCET-2024 Round 2 — bulk folder import (`kea/24 2nd /`, 10 PDFs) — 2026-11-10

10 PDFs (the same lists as Round 1 apart from the private nursing list), no subfolders, 228 pages, printed 23-SEP-24.
Every title prints ROUND 2 / R2, which agrees with the admin-entered round 2. Imports `PDF_20261110045958_4b86e9` …
`PDF_20261110050025_330b39`. The 2024 layout support built for Round 1 read every file with no parser issues.

- **Year safety:** all 1,855 college codes resolve to the same college as in 2024 Round 1, through the 2024-scoped
  mappings and courses created for Round 1. The four farm-science lists have the same value counts as Round 1, but
  only 11–51% of their values are unchanged; they are genuine Round 2 lists.
- **B020 resolved:** Round 2 prints B020 as "H.K.E. Societys Institute of Pharmacy KALBURAGI" (Round 1: "College of
  Pharmacy"). KEA codes are fixed within a counselling year, so 2024 B020 = CareerCompass B079 H.K.E. Society's
  Institute of Pharmacy. 2024 B020/B079 are swapped relative to 2025. A `B079-PHARMD` course was added for its
  Pharm-D seats. The 20 held Round 1 B020 values were imported as well.
- **Result:** 28,331 published ranks extracted; **28,142 imported** (+20 Round 1 B020; 0 failures, 0 conflicts). All
  values match the independent poppler reader. Every stored record matches its import row, with no duplicate keys
  and no record missing a course record. Every other KCET year and round and COMEDK is unchanged (2024 Round 1: +20),
  and the total went from 225,802 to 253,964. College Prediction coverage lists 15 KCET 2024 Round 2 lists.
- **Held (189):** the same groups as Round 1:
  - G041 Keerthi and G572 R S College of Nursing (12)
  - the 13 abbreviation groups (177)

## KEA UGCET-2024 third allotment ("2nd EXT ROUND") — bulk folder import (`kea/24 3rd/`, 10 PDFs) — 2026-11-10

10 PDFs, no subfolders, 228 pages, printed 09/10-OCT-24. KEA titles this allotment "2nd EXT ROUND", "2 EXT ROUND" or
"EXT RND ALLOTMENT" (engineering), with no round number. The admin supplied round 3 for every upload (KEA's third
allotment of 2024, matching the 2025 "THIRD ROUND" lists). The detector now records the printed extended-round text
as `roundLabel`, kept on every record as `metadata.sourceRoundLabel`, while still requiring the admin to supply the
round number. Imports `PDF_20261110053414_126a88` … `PDF_20261110053444_80abd3`.

- **Year safety:** all 1,707 college codes resolve to the same college as in 2024 Rounds 1–2. The importer and the
  independent poppler reader agree on all 19,181 values.
- **Result:** 19,181 published ranks extracted; **19,024 imported** as KCET 2024 round 3 (0 failures, 0 conflicts).
  Every stored record matches its import row and the poppler reader, with no duplicate keys and no record missing a
  course record. Every other KCET year and round and COMEDK is unchanged, and the total went from 253,964 to 272,988.
  College Prediction coverage lists 15 KCET 2024 round-3 lists. KCET 2024 is now R1 31,556 / R2 28,142 / R3 19,024.
- **Held (157):** the same groups as Rounds 1–2:
  - G041 / G572 (11)
  - 13 abbreviation groups (146)
- **Verification note:** a 2024 round's rank total exceeds 32 bits. mongosh returns it as a `Long`, which
  `JSON.stringify` prints as `{high, low}`, so compare such totals numerically.

## KEA UGNEET-2026 Medical / Dental / AYUSH — closing ranks derived from seat allotment lists (`kea/2026/`, 8 PDFs) — 2026-11-10

**Source:** 8 PDFs, no subfolders, 2,617 pages:
- MEDICAL Rounds 1–3 (Round 2 file `mbbs 2nd r .pdf`)
- DENTAL Rounds 1–3
- AYUSH Rounds 1–2

All 8 are KEA "FINAL SEAT ALLOTMENT LIST"s, published 28-08 to 04-11-2026, with one row per candidate: serial, All India Rank, course
code, college, course name with seat type, allotted category, fee and status. **KEA prints no cutoff rank in them.**
With the user's approval, closing ranks are derived: the highest All India Rank holding a seat in the list, per college,
course code (college + programme + seat type) and allotted category. Every seat-holding status counts ("Allotted",
"Reported", "Round-1 Reported", "Not Upgraded", "Upgraded", "Newly Allotted"), because the list is the seat position
at the end of the round. Imports `PDF_20261110055303_8aceee` … `PDF_20261110055327_e9ffb2` (a first upload was discarded
before confirmation to fix wrapped college names).

**Importer support** (`cutoff-allotment-list.parser.ts`; tests in `test/unit/cutoff-pdf-neet-allotment.spec.ts`):
- **Reading rows:** each candidate row is anchored on its course code ("D101DG"); rank, programme, category and status
  are read on the same baseline. College-name fragments are grouped into blocks (lines ~10pt apart) and each block goes
  to the row whose line it contains.
- **Completeness:** serial numbers must run 1…N with no gap or repeat, or the import warns.
- **Output:** one derived cell per college/course code/category, fed into the normal pipeline (mapping, review,
  duplicate checks, confirm).
- **Evidence on each cutoff:** `metadata.valueBasis: 'derived_closing_rank'`, the derivation text, `allotments`,
  `lowestAllottedRank`, `closingCandidateSerial`, `allotmentStatuses`, `printedCourseName` and `keaCourseCode`.
  `sourcePage` is the closing candidate's page.
- **Metadata:** exam UGNEET, year, round ("1st ROUND"), programme (MEDICAL / DENTAL / AYUSH → stream Medical / Dental /
  AYUSH) and the publication date are read from the title.
- **Quota:** the seat type in the course name: GOVT → Government, PRIV → Private, MNG → Management, NRI → NRI.
  Region-coded categories (GMH, 2AH…) are valid in these seat-type quotas; undefined categories stay held.
- **Limits and names:** the PDF page limit was raised from 400 to 1,000. The mapper now recognises the catalogue's full
  programme names (e.g. "Bachelor of Dental Surgery").

**Verification:**
- All 46,287 candidate rows match an independent `pdftotext` reading (serial, rank, course code, programme / seat type,
  category).
- All 10,004 derived cells and all 9,640 stored records match a closing rank and allotment count recomputed
  independently from that reading.
- Every stored record matches its import row, with no duplicate keys and no record missing a course record.
- Every other exam, year and round is unchanged; total went from 272,988 to 282,628.

**Mapping:**
- 115 KEA codes matched CareerCompass's NEET colleges directly.
- CareerCompass's M082–M090 are shifted one code against KEA 2026, so those were mapped by name:
  - KEA M083 → M082 (Dayananda Sagar)
  - KEA M084 → M083 (Chikkaballapura)
  - …and so on, through KEA M091 → M090 (Sri Chamundeshwari).
- Also mapped by name:
  - M037, M062, M070, D337 and D442 (name or spelling variants of the same college)
  - D104 → MSRUAS (E235, new course E235-BDS)
  - Unani I901–I905 → U001–U005
  - Homoeopathy I801 / I803 / I816 / I817 / I819 → H001 / H003 / H006 / H005 / H004
- All 25 mappings are limited to 2026.
- 72 minimal unverified profiles were created, with 73 course records (discipline Medical / Dental / Ayurveda /
  Homeopathy):
  - 30 dental
  - 37 AYUSH
  - 5 medical, plus M082K (Shri Atal Bihari Vajpayee Institute of Medical Science, because CareerCompass M082 is
    another college)

**Result:** 10,004 derived cells; **9,640 imported** as NEET 2026 (counselling authority KEA):
- Medical: R1 1,894, R2 1,922, R3 1,095
- Dental: R1 648, R2 647, R3 551
- AYUSH: R1 1,385, R2 1,498

**Held (364):** KEA special categories that CareerCompass does not define:
- JK, D, XD, PHM, NCC, SPO, CAP
- ME / MU / MM / MA / MC / MK / MEH / MMH
- RC2–RC8

**College Prediction:**
- The NEET API returns these cutoffs for counselling authority KEA and quota Government / Private / Management / NRI.
- NEET prediction recommends only verified colleges (`isVerified: true`), so the 72 new profiles show up only after
  verification.
- The web form's NEET quota (formerly a fixed placeholder) now offers Government / Private / Management / NRI seats
  (`NEET_QUOTAS` in `apps/web/src/app/predictions/constants.ts`).

## KEA UGNEET-2025 Medical / Dental / AYUSH (`kea/2025/`, 11 files) — 2026-11-10

**Files:**
- **Official cutoff lists:** `PROF_CODE_I_H_R1` / `PROF_CODE_I_R_R1` (official KEA AYUSH Round 1 cutoff grids, BHMS, printed
  in the "UGCET-2025 … FOR AYUSH" template on NEET ranks).
- **Seat allotment lists:**
  - MBBS Round 1
  - BDS Round 1
  - BHMS Round 1
  - AYUSH Round 2 (two byte-identical copies, imported once)
  - Medical and Dental "3rd Round Final Seat Allotment List … as per the Orders of Hon'ble High Court in WP
    No.31934/2025" (08-12-2025; these contain only the allotments made in that round, all "Allotted")
- **Not imported:** two "CHOICE-2" lists, which are seat counts with no ranks. The folder has no Medical/Dental
  Round 2 lists.

**Importer changes:**
- A KEA "UGCET" list for AYUSH / Medical / Dental is stored as NEET (warning records the title).
- NEET grid lists take their quota from the seat type in the course name ("BHMS-Govt" → Government), matching the
  allotment-derived records.
- 2025 allotment layouts:
  - No Status column in Round 1.
  - Seat type wrapped across lines ("BAMS-" / "OTHERS").
  - College names start left of their header.
  - Tie-broken half ranks ("59231.5").
  - KEA's misspelling "Reproted" counts as Reported.
  - Category tokens such as "S-G" are kept (and held) rather than dropped.
- 2025's seat type "OTHERS" (course-code letter Q, category OTH) is stored as Management, like 2026's "MNG".
- The court-order note is kept on the round label.

**Method check:** KEA's official BHMS Round 1 cutoffs and the closing ranks derived from the BHMS Round 1 allotment list
agree on all 198 shared cells, with 0 differences. The official values were imported first; the derived list added only the 31
cells KEA's grid does not print (private OPN / OTH seats) and skipped the 198 as identical duplicates.

**Verification:**
- All 18,706 candidate rows and 5,516 derived cells match an independent `pdftotext` reading.
- All 198 official values match the pdftotext grid parse.
- All 4,329 stored records match their import rows, with no duplicate keys and no record missing a course record.
- Year safety: the 215 college codes seen in both years resolve to the same college as in 2026. Five 2026-scoped
  mappings were extended to 2025 (D337, D442, M037, M062, M070), I710 was mapped (older name, same address), and six
  AYUSH colleges absent in 2026 got minimal profiles (I723, I759, I779, I793, I807, I818).
- Every other exam, year and round is unchanged; total went from 282,628 to 286,957.

**Result: 4,329 imported** as NEET 2025:

| Stream | Round | Records | Basis |
|---|---|---|---|
| AYUSH | 1 | 198 + 31 | official + derived |
| AYUSH | 2 | 1,512 | derived |
| Medical | 1 | 1,521 | derived |
| Medical | 3 | 338 | derived, court-order round |
| Dental | 1 | 602 | derived |
| Dental | 3 | 127 | derived, court-order round |

**Held (187):** the same undefined special categories as 2026 (XD, JK, NCC, D, PHM, ME, SPO, minority codes,
RC1–RC7), plus one "S-G".

With two years stored, NEET predictions now assess rank against both years.

## KEA UGNEET-2024 Medical / Dental / AYUSH (`kea/2024/`, 27 files) — 2026-11-10

**Files:**
- **Official cutoff grids (Round 2):** `medi_cutoff_2024_gen_r2_FIN`, `_hk_r2_FIN`, `_priv_r2_FIN` (MBBS + BDS: General,
  Kalyana Karnataka, and Private / NRI / Others) and `ismh_cutoff_2024_gen_r2_FIN`, `_hk_r2_FIN` (BAMS / BHMS / BUMS).
  These are printed in the "MEDICAL / DENTAL CUTOFF RANK OF CET-2024 ( GENERAL ) - ROUND 2 ALLOTMENT" template.
- **Seat allotment lists:**
  - Medical Round 1
  - Dental Round 1 (titled "DENDAL (BDS)", sic)
  - AYUSH Round 1
  - Medical mop-up (`ALL_NEW_622`)
  - Medical mop-up for the 100 new KIMS seats (`KIMS81`)
- **Not imported:** the 17 `MEDI_BULL_*` files (28 pages). These are seat-availability bulletins with no ranks.

**Importer changes:**
- **2024 medical grid template:**
  - Titles: MEDICAL / DENTAL and ISMH are recognised.
  - Rows: label-only header rows can start a row from a single value.
  - Merged digit runs: runs of 6- and 7-digit NEET ranks are split by geometry; the split is flagged when it is not unique.
  - Counselling authority: the template does not print the authority's name. KEA is taken from the template itself (KEA
    college codes, GENERAL / HYD KAR lists), with a warning. This applies to NEET only; KCET 2024 records keep no authority,
    as before.
- **2024 allotment lists:**
  - The Status column is optional (Round 1 has none).
  - Split column headers are handled.
  - Wrapped course-name fragments are joined.
  - College names are grouped by block, ignoring text above the table header.
  - In the KIMS list, the "PREVIOUS ROUND STATUS" columns are ignored. Only each candidate's current allotment counts.
- **Rounds:** the mop-up round is stored as round 3 with its label kept ("MOP-UP ROUND", "MOP-UP ROUND (KIMS NEW 100
  SEATS)").

**Decisions:**
- **Private-grid rows:** 299 rows were approved with a note. That grid prints only the columns that apply to each seat type,
  leaving the rest blank instead of printing "--". Every value matches the poppler reading.
- **KIMS list:** 6 rows were excluded (M003MG GM/STG; M003MP GMP/GMPH/OPN; M003MQ OTH). The same course code and category
  also appear in the main mop-up list, which allots later ranks, so the main list's closing rank is kept. The other 13 KIMS
  cells are new.
- **Grid records:** the 3,276 grid records were first stored without an authority. They were then set to KEA, with
  `metadata.counsellingAuthorityBasis` recording the reason and an audit-log entry for each import. Without it, NEET
  prediction (which requires an authority) could not use them.

**Year safety:** 40 mapping aliases were scoped or extended to [2024]. One AYUSH college absent from CareerCompass got a
minimal unverified profile: I708 Amrutha Ayurvedic Medical College (course I708-BAMS).

**Verification:**
- **Grids:** all 3,306 grid values (3,276 stored + 30 held) match an independent poppler word-box reading, with 0
  differences.
- **Allotment lists:** all 16,693 candidate rows read with no serial gaps. Every stored derived closing rank equals the
  highest rank recomputed from `pdftotext -layout`.
- **Records:** all 6,940 stored records match their import rows (value, file, page). There are no duplicate keys and no
  record without a college course.
- **Other data:** only the NEET 2024 groups changed. The total went from 286,957 to 293,897.
- **Prediction:** NEET predictions now return 2024 Round 1, 2 and 3 history (for example, KLE JGMM MBBS Government GM:
  R2 78,997).

**Result: 6,940 imported** as NEET 2024:

| Stream | Round | Records | Basis |
|---|---|---|---|
| Medical (MBBS) | 1 | 1,497 | derived |
| Dental (BDS) | 1 | 605 | derived |
| AYUSH | 1 | 1,422 | derived |
| Medical (MBBS) | 2 | 1,488 | official grid |
| Dental (BDS) | 2 | 586 | official grid |
| AYUSH | 2 | 1,202 | official grid |
| Medical (MBBS) | 3 (mop-up) | 127 + 13 | derived (main + KIMS) |

**Held (175):** undefined special categories, as in 2025 and 2026: JK, PH, D, ME, XD, NCC, the minority codes MM / MU / MA /
MMH / MEH / MC / MK, SPO, RC2–RC8, CAP, PHM and one "S-G".

**NEET prediction now uses every stored KEA column (2026-11-10).** Before this change, NEET matched the printed category
exactly, so only GM ever found data ("SC" never reached KEA's "SCG").

The API (`neetCutoffCategory` in `prediction-engine.service.ts`) now maps seat type, category, reservation and region to the
column KEA prints:

| Seat type | Categories offered | Rural / Kannada medium | Kalyana Karnataka | Example |
|---|---|---|---|---|
| Government | GM, SC, ST, Cat-1, 2A, 2B, 3A, 3B, SC-A … SC-C | yes (R / K) | yes (H) | SC + Rural + Kalyana Karnataka → SCRH |
| Private | GMP, OPN | no | GMP only | GMP + Kalyana Karnataka → GMPH |
| NRI | NRI | no | no | NRI |
| Management | OTH | no | no | OTH |

- Combinations KEA does not publish are rejected, for example GM on Private seats or Kalyana Karnataka OPN.
- EWS was removed, because KEA's UGNEET lists print no EWS column.
- The form has a "Seat region" select, shows the categories for the chosen seat type, and offers Rural / Kannada medium for
  Government seats.
- The results note names the KEA column compared, for example "Government · SCRH closing ranks (51 verified records …)".

## KEA UGNEET-2023 Medical / Dental / AYUSH (`kea/2023/`, 7 PDFs) — 2026-11-10

**Files:**
- **Official cutoff grids (Round 1):** `medi_cutoff_2023_gen`, `_hk` and `_priv` (MBBS + BDS: General columns, Kalyana Karnataka
  "H" columns, and Private / NRI / Others). Titled "MEDICAL / DENTAL CUTOFF RANK OF UGNEET-2023 - FIRST ROUND ALLOTMENT".
  The folder has no AYUSH (ISMH) grid.
- **Seat allotment lists:**
  - Medical 2nd round (`UGALLOT_2023_M1`; the file name says M1, but the title says 2nd ROUND)
  - Dental 2nd round (`UGALLOT_2023_D1`)
  - Medical mop-up (`RC8_MOPUP_UGALLOT_2023`)
  - AYUSH mop-up (`final_ayush_ALLOT_2023`: BAMS, BHMS and BUMS)
- **Rounds:** both mop-up lists are stored as round 3, with the label "MOP-UP ROUND" kept, as in 2024.

**Importer changes:**
- **Allotment lists:**
  - The course-code column header "College" / "Type" is accepted, as is "Name of the Medical College Allotted.".
  - "N/A" in the fee column (K.G.F. Dental's NRI / Others seats) is read as a missing fee, not a seat status; those 8
    candidates hold seats.
  - A title drawn as two text runs ("UG NEET -2023 AYUSH MOPUP" + "ROUND SEAT ALLOTMENT LIST") is also read as one line.
- **Grids:** the 2023 titles name no seat type. Each row's quota comes from the seat type in its course name
  ("MBBS-GOVT."), and the Kalyana Karnataka columns keep their "H" codes. A KCET list with no seat type is still blocked.
- **Counselling authority:** neither the 2023 grids nor the 2023 lists print "Karnataka Examinations Authority". KEA is taken
  from the format, with a warning: the cutoff-list template, or the allotment-list template with KEA course codes and the
  "Course_fees" / "Allotted Category" columns. The 2,595 list records were first stored without an authority. They were then
  set to KEA, with `metadata.counsellingAuthorityBasis` and an audit-log entry for each import.
- **Regression check:** all 19 earlier NEET allotment lists (2024–2026) re-parse to identical candidates, closing ranks and
  detected metadata.

**Mapping (year-scoped to 2023):**
- **Same college as later years:** 37 codes. 34 of them carried existing 2024 mappings, which were extended to include 2023.
  I756 matches the college KEA lists under that code in 2026.
- **Renumbered college:** I760 in 2023 is CareerCompass I727. The college has the same Latthe Education Society name and
  Bedkihal / Shamanewadi address, which KEA lists under I727 from 2024.
- **New profiles:** three AYUSH colleges absent from CareerCompass got minimal unverified profiles, each with a BAMS course:
  - I702 Indian Institute of Ayurvedic Medicine and Research, Bengaluru
  - I737 Dr. Taluk Shikshanaprasaraka Sahakaramandali Ayurvedic Medical College, Sindagi (a different college from I734 in
    Haveri)
  - I770 Akkamahadevi Ayurvedic Medical College and Research Center, Bidar

**Decisions:** 276 private-grid rows were approved with a note. That grid leaves non-applicable columns blank, and every value
matches the poppler reading.

**Verification:**
- **Grids:** all 2,039 grid values (2,009 stored + 30 held) match an independent poppler word-box reading, with 0
  differences.
- **Allotment lists:** all 12,878 candidate rows read with no serial gaps. Every derived closing rank, and its allotment count,
  equals a `pdftotext -layout` recomputation.
- **Records:** all 4,604 records match their import rows. There are no duplicate keys, no record is missing a college course,
  and every record carries authority KEA.
- **Other data:** only the NEET 2023 groups changed. The total went from 293,897 to 298,501.
- **Prediction:** NEET predictions return 2023 history; for example, KLE JGMM MBBS Government GM: R1 72,354, R2 80,673,
  mop-up 80,176. As before, prediction lists only verified colleges: 9 of the 38 dental colleges with 2023 BDS cutoffs.

**Result: 4,604 imported** as NEET 2023:

| Stream | Round | Records | Basis |
|---|---|---|---|
| Medical (MBBS) | 1 | 1,413 | official grid |
| Dental (BDS) | 1 | 596 | official grid |
| Medical (MBBS) | 2 | 1,435 | derived |
| Dental (BDS) | 2 | 588 | derived |
| Medical (MBBS) | 3 (mop-up) | 145 | derived |
| AYUSH (BAMS / BHMS / BUMS) | 3 (mop-up) | 427 | derived |

**Held (155):** undefined special categories, as in other years: JK, ME, PH, D, NCC, SPO, XD, the minority codes MM / MU / MMH /
MA / MEH / MC, RC2–RC8 and CAP.
