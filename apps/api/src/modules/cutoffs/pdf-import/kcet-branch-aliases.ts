/**
 * Verified mapping from KEA engineering course names to KEA's official
 * two-letter course codes.
 *
 * KEA's 2026 cutoff PDFs print only the course *name*; earlier KEA cutoff
 * PDFs print the official code next to an abbreviated name (the files in
 * apps/api/data/kcet-sources). Every entry here records that official
 * abbreviation as evidence. A name is mapped only when it means exactly
 * that programme — no fuzzy or partial matching is done anywhere. Names
 * that are not listed (for example most "B TECH IN …" university
 * programmes, whose KEA codes are per-university) fall through to an exact
 * college-course-name match or to manual review.
 *
 * `publishedNames` are names as printed in KEA cutoff PDFs. `courseNames`
 * are spellings used by college course records in this database for the
 * same programme, so a college's existing course can be recognised as the
 * same official branch.
 */
export interface KcetBranchAlias {
  code: string;
  canonicalName: string;
  /** The official KEA code and abbreviation this entry is based on. */
  evidence: string;
  publishedNames: string[];
  courseNames: string[];
}

const KEA_2023 = 'KEA CET-2023 engineering cutoff PDFs (data/kcet-sources)';

export const KCET_BRANCH_ALIASES: KcetBranchAlias[] = [
  { code: 'CS', canonicalName: 'Computer Science and Engineering', evidence: `${KEA_2023}: "CS Computers"`,
    publishedNames: ['COMPUTER SCIENCE AND ENGINEERING'],
    courseNames: ['Computer Science Engineering', 'Computer Science & Engineering', 'CSE'] },
  { code: 'IE', canonicalName: 'Information Science and Engineering', evidence: `${KEA_2023}: "IE Info.Science"`,
    publishedNames: ['INFORMATION SCIENCE AND ENGINEERING'],
    courseNames: ['Information Science Engineering', 'Information Science & Engineering', 'ISE'] },
  { code: 'EC', canonicalName: 'Electronics and Communication Engineering', evidence: `${KEA_2023}: "EC Electronics"`,
    publishedNames: ['ELECTRONICS AND COMMUNICATION ENGG'],
    courseNames: ['Electronics and Communication Engineering', 'Electronics & Communication Engineering', 'Electronics & Communication', 'ECE'] },
  { code: 'EE', canonicalName: 'Electrical and Electronics Engineering', evidence: `${KEA_2023}: "EE Electrical"`,
    publishedNames: ['ELECTRICAL & ELECTRONICS ENGINEERING'],
    courseNames: ['Electrical and Electronics Engineering', 'EEE'] },
  { code: 'ME', canonicalName: 'Mechanical Engineering', evidence: `${KEA_2023}: "ME Mechanical"`,
    publishedNames: ['MECHANICAL ENGINEERING'], courseNames: [] },
  { code: 'CE', canonicalName: 'Civil Engineering', evidence: `${KEA_2023}: "CE Civil"`,
    publishedNames: ['CIVIL ENGINEERING'], courseNames: [] },
  { code: 'AI', canonicalName: 'Artificial Intelligence and Machine Learning', evidence: `${KEA_2023}: "AI Artificial Intelligence" (AD is listed separately as "Artificial Intel, Data Sc")`,
    publishedNames: ['ARTIFICIAL INTELLIGENCE AND MACHINE LEARNING'],
    courseNames: ['Artificial Intelligence & Machine Learning', 'AI & Machine Learning', 'AI and Machine Learning'] },
  { code: 'AD', canonicalName: 'Artificial Intelligence and Data Science', evidence: `${KEA_2023}: "AD Artificial Intel, Data Sc"`,
    publishedNames: ['ARTIFICIAL INTELLIGENCE AND DATA SCIENCE'],
    courseNames: ['Artificial Intelligence & Data Science', 'AI and Data Science', 'AI & Data Science'] },
  { code: 'CA', canonicalName: 'Computer Science and Engineering (Artificial Intelligence and Machine Learning)', evidence: `${KEA_2023}: "CA CS (AI, Machine Learning)"`,
    publishedNames: ['COMPUTER SCIENCE AND ENGG(ARTIFICIAL INTELLIGENCE AND MACHINE LEARNING)', 'COMPUTER SCIENCE AND ENGINEERING (AIML)'],
    courseNames: ['Computer Science Engineering (AI & ML)', 'Computer Science and Engineering (AI & ML)', 'Computer Science and Engineering (AI & Machine Learning)',
      'Computer Science Engineering - AI & ML', 'CSE - Artificial Intelligence & Machine Learning', 'CSE (AI & ML)'] },
  { code: 'CF', canonicalName: 'Computer Science and Engineering (Artificial Intelligence)', evidence: `${KEA_2023}: "CF CS(Artificial Intel.)"`,
    publishedNames: ['COMPUTER SCIENCE AND ENGG (ARTIFICIAL INTELLIGENCE)'], courseNames: [] },
  { code: 'DS', canonicalName: 'Computer Science and Engineering (Data Science)', evidence: `${KEA_2023}: "DS Comp. Sc. Engg- Data Sc."`,
    publishedNames: ['COMPUTER SCIENCE AND ENGINEERING(DATA SCIENCE)'],
    courseNames: ['Computer Science Engineering (Data Science)', 'Computer Science & Engineering (Data Science)', 'Computer Science Engineering - Data Science', 'CSE (Data Science)', 'CSE - Data Science'] },
  { code: 'CY', canonicalName: 'Computer Science and Engineering (Cyber Security)', evidence: `${KEA_2023}: "CY CS- Cyber Security"`,
    publishedNames: ['COMPUTER SCIENCE AND ENGINEERING (CYBER SECURITY)'],
    courseNames: ['Computer Science Engineering (Cyber Security)', 'Computer Science Engineering (Cybersecurity)', 'CSE - Cyber Security'] },
  { code: 'IC', canonicalName: 'Computer Science and Engineering (IoT, Cyber Security including Blockchain Technology)', evidence: `${KEA_2023}: "IC CS-IoT, Cyber Security"`,
    publishedNames: ['COMPUTER SCIENCE AND ENGG(INTERNET OF THINGS & CYBER SECURITY INCLUDING BLOCK CHAIN TECH)'],
    courseNames: ['Computer Science and Engineering (IoT, Cyber Security incl. Blockchain)'] },
  { code: 'IO', canonicalName: 'Computer Science and Engineering (Internet of Things)', evidence: `${KEA_2023}: "IO CS- Internet of Things"`,
    publishedNames: ['COMPUTER SCIENCE AND ENGG(INTERNET OF THINGS)'], courseNames: [] },
  { code: 'CB', canonicalName: 'Computer Science and Business Systems', evidence: `${KEA_2023}: "CB Comp. Sc. and Bus Sys."`,
    publishedNames: ['COMPUTER SCIENCE AND BUSINESS SYSTEMS'], courseNames: [] },
  { code: 'CD', canonicalName: 'Computer Science and Design', evidence: `${KEA_2023}: "CD Computer Sc. and Design"`,
    publishedNames: ['COMPUTER SCIENCE AND DESIGN'], courseNames: [] },
  { code: 'CO', canonicalName: 'Computer Engineering', evidence: `${KEA_2023}: "CO Computer Engineering"`,
    publishedNames: ['COMPUTER ENGINEERING'], courseNames: [] },
  { code: 'CC', canonicalName: 'Computer and Communication Engineering', evidence: `${KEA_2023}: "CC Computer and Comm. Engg."`,
    publishedNames: ['COMPUTER AND COMMUNICATION ENGINEERING'], courseNames: [] },
  { code: 'ES', canonicalName: 'Electronics and Computer Engineering', evidence: `${KEA_2023}: "ES Electronics and Computer"`,
    publishedNames: ['ELECTRONICS & COMPUTER ENGINEERING'], courseNames: [] },
  { code: 'EI', canonicalName: 'Electronics and Instrumentation Engineering', evidence: `${KEA_2023}: "EI Elec. Inst. Engg"`,
    publishedNames: ['ELECTRONICS AND INSTRUMENTATION ENGINEERING'], courseNames: [] },
  { code: 'ET', canonicalName: 'Electronics and Telecommunication Engineering', evidence: `${KEA_2023}: "ET Elec. Telecommn. Engg."`,
    publishedNames: ['ELECTRONICS AND TELECOMMUNICATION ENGINEERING'], courseNames: [] },
  { code: 'EV', canonicalName: 'Electronics and Communication Engineering (VLSI Design and Technology)', evidence: `${KEA_2023}: "EV EC Engg(VLSI Design)"`,
    publishedNames: ['ELECTRONICS AND COMMUNICATION ENGG (VLSI DESIGN AND TECHNOLOGY)'], courseNames: [] },
  { code: 'IM', canonicalName: 'Industrial Engineering and Management', evidence: `${KEA_2023}: "IM Ind. Engg. Mgmt."`,
    publishedNames: ['INDUSTRIAL ENGINEERING & MANAGEMENT'], courseNames: [] },
  { code: 'IP', canonicalName: 'Industrial and Production Engineering', evidence: `${KEA_2023}: "IP Ind.Prodn."`,
    publishedNames: ['INDUSTRIAL & PRODUCTION ENGINEERING'], courseNames: [] },
  { code: 'AE', canonicalName: 'Aeronautical Engineering', evidence: `${KEA_2023}: "AE Aeronaut.Engg"`,
    publishedNames: ['AERONAUTICAL ENGINEERING'], courseNames: [] },
  { code: 'SE', canonicalName: 'Aerospace Engineering', evidence: `${KEA_2023}: "SE Aero Space Engg."`,
    publishedNames: ['AERO SPACE ENGINEERING'], courseNames: ['Aerospace Engineering'] },
  { code: 'AU', canonicalName: 'Automobile Engineering', evidence: `${KEA_2023}: "AU Automobile"`,
    publishedNames: ['AUTOMOBILE ENGINEERING'], courseNames: [] },
  { code: 'AT', canonicalName: 'Automotive Engineering', evidence: `${KEA_2023}: "AT Automotive Engg."`,
    publishedNames: ['AUTOMOTIVE ENGINEERING'], courseNames: [] },
  { code: 'BT', canonicalName: 'Biotechnology', evidence: `${KEA_2023}: "BT Bio Technology"`,
    publishedNames: ['BIO-TECHNOLOGY'], courseNames: [] },
  { code: 'BM', canonicalName: 'Biomedical Engineering', evidence: `${KEA_2023}: "BM Bio Medical"`,
    publishedNames: ['BIO-MEDICAL ENGINEERING'], courseNames: [] },
  { code: 'BR', canonicalName: 'Biomedical and Robotic Engineering', evidence: `${KEA_2023}: "BR BioMed. and Robotic Engg"`,
    publishedNames: ['BIOMEDICAL AND ROBOTIC ENGINEERING'], courseNames: [] },
  { code: 'CH', canonicalName: 'Chemical Engineering', evidence: `${KEA_2023}: "CH Chemical"`,
    publishedNames: ['CHEMICAL ENGINEERING'], courseNames: [] },
  { code: 'MD', canonicalName: 'Medical Electronics Engineering', evidence: `${KEA_2023}: "MD Med.Elect."`,
    publishedNames: ['MEDICAL ELECTRONICS ENGINEERING'], courseNames: [] },
  { code: 'MT', canonicalName: 'Mechatronics Engineering', evidence: `${KEA_2023}: "MT Mechatronics"`,
    publishedNames: ['MECHATRONICS'], courseNames: ['Mechatronics Engineering'] },
  { code: 'MR', canonicalName: 'Marine Engineering', evidence: `${KEA_2023}: "MR Marine Engineering"`,
    publishedNames: ['MARINE ENGINEERING'], courseNames: [] },
  { code: 'MN', canonicalName: 'Mining Engineering', evidence: `${KEA_2023}: "MN Mining"`,
    publishedNames: ['MINING ENGINEERING'], courseNames: [] },
  { code: 'MM', canonicalName: 'Mechanical and Smart Manufacturing', evidence: `${KEA_2023}: "MM Mechanical, Smart Manf."`,
    publishedNames: ['MECHANICAL AND SMART MANUFACTURING'], courseNames: [] },
  { code: 'MK', canonicalName: 'Mechanical Engineering (Kannada Medium)', evidence: `${KEA_2023}: "MK Mechanical Engg (Kannada)"`,
    publishedNames: ['MECHANICAL ENGINEERING (KANNADA MEDIUM)'], courseNames: [] },
  { code: 'CV', canonicalName: 'Civil Environmental Engineering', evidence: `${KEA_2023}: "CV Civil Environment Engg"`,
    publishedNames: ['CIVIL ENVIRONMENTAL ENGINEERING'], courseNames: [] },
  { code: 'ST', canonicalName: 'Silk Technology', evidence: `${KEA_2023}: "ST Silk Tech."`,
    publishedNames: ['SILK TECHNOLOGY'], courseNames: [] },
  { code: 'TX', canonicalName: 'Textile Technology', evidence: `${KEA_2023}: "TX Textiles"`,
    publishedNames: ['TEXTILES TECHNOLOGY'], courseNames: ['Textile Technology'] },
  { code: 'CR', canonicalName: 'Ceramics and Cement Engineering', evidence: `${KEA_2023}: "CR Ceramics"`,
    publishedNames: ['CERAMICS & CEMENT ENGINEERING'], courseNames: [] },
  { code: 'CT', canonicalName: 'Construction Technology and Management', evidence: `${KEA_2023}: "CT Const. Tech. Mgmt."`,
    publishedNames: ['CONSTRUCTION TECHNOLOGY AND MGMT'], courseNames: [] },
  { code: 'PT', canonicalName: 'Polymer Science and Technology', evidence: `${KEA_2023}: "PT Polymer Tech."`,
    publishedNames: ['POLYMER SCIENCE & TECHNOLOGY'], courseNames: [] },
  { code: 'EA', canonicalName: 'Agriculture Engineering', evidence: `${KEA_2023}: "EA Agriculture Engineering"`,
    publishedNames: ['AGRICULTURE ENGINEERING'], courseNames: [] },
  { code: 'EN', canonicalName: 'Environmental Engineering', evidence: `${KEA_2023}: "EN Environmental"`,
    publishedNames: ['ENVIRONMENTAL ENGINEERING'], courseNames: [] },
  { code: 'RA', canonicalName: 'Robotics and Automation', evidence: `${KEA_2023}: "RA Robotics and Automation"`,
    publishedNames: ['ROBOTICS AND AUTOMATION'], courseNames: ['Robotics & Automation Engineering'] },
  { code: 'RI', canonicalName: 'Robotics and Artificial Intelligence', evidence: `${KEA_2023}: "RI Robotics and AI"`,
    publishedNames: ['ROBOTICS AND ARTIFICIAL INTELLIGENCE'], courseNames: [] },
  { code: 'RO', canonicalName: 'Automation and Robotics Engineering', evidence: `${KEA_2023}: "RO Auto. And Robot."`,
    publishedNames: ['AUTOMATION AND ROBOTIC ENGINEERING'], courseNames: [] },
  { code: 'OT', canonicalName: 'Industrial IoT', evidence: `${KEA_2023}: "OT Industrial IOT"`,
    publishedNames: ['INDUSTRIAL IOT'], courseNames: [] },
  { code: 'DC', canonicalName: 'Data Sciences', evidence: `${KEA_2023}: "DC Data Sciences"`,
    publishedNames: ['DATA SCIENCES'], courseNames: [] },
  { code: 'UP', canonicalName: 'Planning', evidence: `${KEA_2023}: "UP Planning"`,
    publishedNames: ['PLANNING'], courseNames: [] },
];

/**
 * Compact comparison key: upper case, "&" read as "AND", "ENGG" read as
 * "ENGINEERING", then every non-alphanumeric character removed. This makes
 * the key immune to KEA's mid-word line wraps ("INSTRUMENTATIO / N").
 */
export function branchKey(name: string): string {
  return name
    .toUpperCase()
    .replace(/&/g, ' AND ')
    .replace(/\bENGG\b\.?/g, 'ENGINEERING')
    .replace(/[^A-Z0-9]/g, '');
}

const B_TECH_PREFIX = /^\s*(?:B\.?\s*TECH\.?|BTECH)\s+IN\s+/i;

/** Splits a "B TECH IN X" programme name into its degree prefix and base name. */
export function splitDegreePrefix(name: string): { degree: 'B.Tech' | null; base: string } {
  const m = name.match(B_TECH_PREFIX);
  return m ? { degree: 'B.Tech', base: name.slice(m[0].length) } : { degree: null, base: name };
}

const BY_KEY = new Map<string, KcetBranchAlias>();
for (const alias of KCET_BRANCH_ALIASES) {
  for (const name of [alias.canonicalName, ...alias.publishedNames, ...alias.courseNames]) {
    const key = branchKey(name);
    const existing = BY_KEY.get(key);
    if (existing && existing.code !== alias.code) {
      throw new Error(`Branch alias "${name}" maps to both ${existing.code} and ${alias.code}`);
    }
    BY_KEY.set(key, alias);
  }
}

export function aliasForBranchName(name: string): KcetBranchAlias | null {
  return BY_KEY.get(branchKey(name)) ?? null;
}

export function aliasForCode(code: string): KcetBranchAlias | null {
  return KCET_BRANCH_ALIASES.find(a => a.code === code) ?? null;
}

/** Words used to rebuild mid-word line wraps for display only. */
export const BRANCH_VOCABULARY: Set<string> = new Set(
  KCET_BRANCH_ALIASES
    .flatMap(a => [a.canonicalName, ...a.publishedNames])
    .flatMap(n => n.toUpperCase().split(/[^A-Z]+/))
    .filter(w => w.length > 2)
    .concat(['INSTRUMENTATION', 'TELECOMMUNICATION', 'PHARMACEUTICAL', 'ARTIFICIAL', 'ARTIFICAL', 'INTELLIGENCE', 'DATA', 'CYBER', 'VLSI', 'BLOCK', 'DEV', 'DEVOPS', 'SOFTWARE', 'TECHNOLOGY', 'EXCLUSIVELY']),
);
