#!/usr/bin/env python3
"""
parse_nursing_hk_pdf.py
Parse all 46 pages of KCET 2026 Round 2 Nursing (Kalyana Karnataka / 371j) cutoff text.
Emits scratch/nursing_2026_r2_hk_parsed.json
"""
import re, json

TXT = "/Users/iranna/.gemini/antigravity/brain/123b2630-9165-4758-b42b-3501681d57da/scratch/nu_26_2nd_r_hk.txt"

CATEGORIES = [
    '1H','1KH','1RH',
    '2AH','2AKH','2ARH',
    '2BH','2BKH','2BRH',
    '3AH','3AKH','3ARH',
    '3BH','3BKH','3BRH',
    'GMH','GMKH','GMPH','GMRH',
    'S1H','S1KH','S1RH',
    'S2H','S2KH','S2RH',
    'S3H','S3KH','S3RH',
    'S4H','S4KH','S4RH',
    'STH','STKH','STRH',
]

def parse_rank(val):
    v = val.strip()
    if not v or v == '--':
        return None
    try:
        f = float(v.replace(',',''))
        return int(f) if f == int(f) else f
    except:
        return None

def tokens_to_ranks(tokens):
    ranks = {}
    for i, cat in enumerate(CATEGORIES):
        ranks[cat] = parse_rank(tokens[i]) if i < len(tokens) else None
    return ranks

with open(TXT, encoding='utf-8') as f:
    raw_lines = f.readlines()

records = []
current_college = None
current_college_name = ""
current_page = 1
i = 0

PAGE_RE = re.compile(r'Page\s+(\d+)\s+of\s+46')
COLLEGE_RE = re.compile(r'^College:\s+(G\d+)(?:\s+(.*))?$')
GOVT_RE = re.compile(r'^\s*BS\.?c\s+Nursing\s+Govt\b', re.I)
PVT_FULL_RE = re.compile(r'^\s*BS\.?c\s+Nursing\s+Private\b', re.I)
BSC_RE = re.compile(r'^\s*BS\.?c\s+Nursing\b', re.I)
PRIVATE_RE = re.compile(r'^\s*Private\s*$', re.I)

while i < len(raw_lines):
    line = raw_lines[i].strip('\r\n\x0c')

    # Page footer
    m_page = PAGE_RE.search(line)
    if m_page:
        current_page = int(m_page.group(1))
        i += 1
        continue

    # College heading
    m_col = COLLEGE_RE.match(line)
    if m_col:
        current_college = m_col.group(1)
        current_college_name = (m_col.group(2) or '').strip()
        i += 1
        continue

    if current_college is None:
        i += 1
        continue

    # Govt row
    if GOVT_RE.match(line):
        tokens = line.split()[3:]
        if len(tokens) == 34:
            ranks = tokens_to_ranks(tokens)
            records.append({
                'collegeCode': current_college,
                'collegeHeading': current_college_name,
                'page': current_page,
                'courseType': 'Govt',
                'courseName': 'BS.c Nursing Govt',
                'ranks': ranks
            })
        i += 1
        continue

    # Pvt row on single line
    if PVT_FULL_RE.match(line):
        tokens = line.split()[3:]
        if len(tokens) == 34:
            ranks = tokens_to_ranks(tokens)
            records.append({
                'collegeCode': current_college,
                'collegeHeading': current_college_name,
                'page': current_page,
                'courseType': 'Private',
                'courseName': 'BS.c Nursing Private',
                'ranks': ranks
            })
        i += 1
        continue

    # Pvt row split across two lines
    if BSC_RE.match(line):
        peek = raw_lines[i+1].strip('\r\n\x0c') if i+1 < len(raw_lines) else ''
        if PRIVATE_RE.match(peek):
            tokens = line.split()[2:]
            if len(tokens) == 34:
                ranks = tokens_to_ranks(tokens)
                records.append({
                    'collegeCode': current_college,
                    'collegeHeading': current_college_name,
                    'page': current_page,
                    'courseType': 'Private',
                    'courseName': 'BS.c Nursing Private',
                    'ranks': ranks
                })
            i += 2
            continue

    i += 1

print(f"Total rows extracted: {len(records)}")
unique_colleges = sorted(list(set(r['collegeCode'] for r in records)))
print(f"Unique colleges: {len(unique_colleges)}")
govt_rows = [r for r in records if r['courseType'] == 'Govt']
pvt_rows = [r for r in records if r['courseType'] == 'Private']
print(f"Govt rows: {len(govt_rows)}, Pvt rows: {len(pvt_rows)}")

non_null_ranks = sum(1 for r in records for v in r['ranks'].values() if v is not None)
print(f"Total non-null rank cells: {non_null_ranks}")

out_path = "/Users/iranna/.gemini/antigravity/brain/123b2630-9165-4758-b42b-3501681d57da/scratch/nursing_2026_r2_hk_parsed.json"
with open(out_path, 'w') as f:
    json.dump(records, f)
print(f"Successfully saved to {out_path}")
