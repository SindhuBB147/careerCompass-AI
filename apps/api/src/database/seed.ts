/**
 * Run with: npx ts-node src/database/seed.ts
 * Seeds the local dev database with the four supported exams and
 * a representative set of Karnataka engineering colleges.
 */
import mongoose from 'mongoose';

const MONGO_URI = process.env.MONGO_URI ?? 'mongodb://localhost:27017/career-compass-dev';

const EXAMS = [
  { code: 'KCET', name: 'Karnataka Common Entrance Test', conductingBody: 'Karnataka Examinations Authority', applicableStates: ['Karnataka'], year: 2026, rounds: [
    { roundNumber: 1, name: 'Round 1', choiceFillingStart: new Date('2026-07-25'), choiceFillingEnd: new Date('2026-07-30'), cutoffReleaseDate: new Date('2026-08-02'), reportingDeadline: new Date('2026-08-06'), status: 'upcoming' },
    { roundNumber: 2, name: 'Round 2', choiceFillingStart: new Date('2026-08-10'), choiceFillingEnd: new Date('2026-08-14'), cutoffReleaseDate: new Date('2026-08-17'), reportingDeadline: new Date('2026-08-21'), status: 'upcoming' },
  ], isActive: true },
  { code: 'COMEDK', name: 'Consortium of Medical, Engineering and Dental Colleges of Karnataka', conductingBody: 'COMEDK', applicableStates: ['Karnataka'], year: 2026, rounds: [
    { roundNumber: 1, name: 'Round 1', choiceFillingStart: new Date('2026-07-20'), choiceFillingEnd: new Date('2026-07-28'), status: 'upcoming' },
  ], isActive: true },
  { code: 'JEE', name: 'Joint Entrance Examination (Main)', conductingBody: 'NTA', applicableStates: ['Karnataka'], year: 2026, rounds: [], isActive: true },
  { code: 'NEET', name: 'National Eligibility cum Entrance Test', conductingBody: 'NTA', applicableStates: ['Karnataka'], year: 2026, rounds: [], isActive: true },
];

const COLLEGES = [
  { name: 'R.V. College of Engineering', aliasNames: ['RVCE'], state: 'Karnataka', city: 'Bengaluru', affiliatedUniversity: 'VTU',
    accreditation: { naac: 'A++', nbaCourses: ['CSE', 'ECE'], nirfRank: 97 },
    courses: [
      { courseId: 'RVCE-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.', intake: 180, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 220000 },
      { courseId: 'RVCE-ECE', name: 'Electronics & Communication', degreeType: 'B.E.', intake: 120, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 210000 },
    ],
    placementSummary: [
      { year: 2025, placementPercentage: 92, medianPackage: 850000, topRecruiters: ['Microsoft', 'Deloitte', 'Cisco'] },
      { year: 2024, placementPercentage: 90, medianPackage: 800000, topRecruiters: ['Amazon', 'TCS', 'Infosys'] },
    ],
    infrastructure: { hostel: true, library: true, labs: ['AI Lab', 'IoT Lab'] },
    contact: { website: 'https://rvce.edu.in', address: 'Mysuru Road, Bengaluru' },
    isVerified: true },
  { name: 'B.M.S. College of Engineering', aliasNames: ['BMSCE'], state: 'Karnataka', city: 'Bengaluru', affiliatedUniversity: 'VTU',
    accreditation: { naac: 'A+', nirfRank: 82 },
    courses: [
      { courseId: 'BMS-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.', intake: 120, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 195000 },
      { courseId: 'BMS-ISE', name: 'Information Science Engineering', degreeType: 'B.E.', intake: 60, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 190000 },
    ],
    placementSummary: [
      { year: 2025, placementPercentage: 88, medianPackage: 750000, topRecruiters: ['Wipro', 'Infosys', 'Accenture'] },
    ],
    isVerified: true },
  { name: 'M.S. Ramaiah Institute of Technology', aliasNames: ['MSRIT'], state: 'Karnataka', city: 'Bengaluru', affiliatedUniversity: 'VTU',
    accreditation: { naac: 'A+', nirfRank: 105 },
    courses: [
      { courseId: 'MSRIT-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.', intake: 180, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 200000 },
    ],
    isVerified: true },
  { name: 'PES University', aliasNames: ['PESU'], state: 'Karnataka', city: 'Bengaluru',
    accreditation: { naac: 'A+', nirfRank: 65 },
    courses: [
      { courseId: 'PES-CSE', name: 'Computer Science Engineering', degreeType: 'B.Tech', intake: 480, examsAccepted: ['KCET', 'COMEDK', 'JEE'], feePerYear: 350000 },
    ],
    placementSummary: [
      { year: 2025, placementPercentage: 85, medianPackage: 1200000, topRecruiters: ['Google', 'Microsoft', 'Amazon'] },
    ],
    isVerified: true },
  { name: 'NIE Mysore', aliasNames: ['NIE'], state: 'Karnataka', city: 'Mysuru', affiliatedUniversity: 'VTU',
    accreditation: { naac: 'A', nirfRank: 150 },
    courses: [
      { courseId: 'NIE-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.', intake: 120, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 130000 },
      { courseId: 'NIE-ME', name: 'Mechanical Engineering', degreeType: 'B.E.', intake: 60, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 110000 },
    ],
    isVerified: true },
  { name: 'University Visvesvaraya College of Engineering', aliasNames: ['UVCE'], state: 'Karnataka', city: 'Bengaluru', affiliatedUniversity: 'Bangalore University',
    courses: [
      { courseId: 'UVCE-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.', intake: 60, examsAccepted: ['KCET'], feePerYear: 40000 },
    ],
    bannerImage: 'https://upload.wikimedia.org/wikipedia/commons/thumb/7/74/UVCE_Main_Building.jpg/250px-UVCE_Main_Building.jpg',
    isVerified: true },
  { name: 'Government S.K.S.J. Institute of Technology', aliasNames: ['GSKSJTI', 'SKSJTI'], state: 'Karnataka', city: 'Bengaluru', affiliatedUniversity: 'VTU',
    courses: [
      { courseId: 'SKSJTI-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.', intake: 60, examsAccepted: ['KCET'], feePerYear: 45000 },
    ],
    isVerified: true },
  { name: 'Dr. Ambedkar Institute of Technology', aliasNames: ['Dr. AIT', 'AIT'], state: 'Karnataka', city: 'Bengaluru', affiliatedUniversity: 'VTU',
    courses: [
      { courseId: 'DRAIT-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.', intake: 120, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 150000 },
    ],
    isVerified: true },
  { name: 'Dayananda Sagar College of Engineering', aliasNames: ['DSCE'], state: 'Karnataka', city: 'Bengaluru', affiliatedUniversity: 'VTU',
    courses: [
      { courseId: 'DSCE-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.', intake: 180, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 200000 },
    ],
    bannerImage: 'https://upload.wikimedia.org/wikipedia/commons/thumb/d/dd/DSCE_Logo.jpg/250px-DSCE_Logo.jpg',
    isVerified: true },
  { name: 'Bangalore Institute of Technology', aliasNames: ['BIT'], state: 'Karnataka', city: 'Bengaluru', affiliatedUniversity: 'VTU',
    courses: [
      { courseId: 'BIT-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.', intake: 120, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 190000 },
    ],
    bannerImage: 'https://upload.wikimedia.org/wikipedia/en/thumb/d/d7/Bangalore_Institute_of_Technology_logo.png/250px-Bangalore_Institute_of_Technology_logo.png',
    isVerified: true },
  { name: 'Islamia Institute of Technology', aliasNames: ['IIT Bangalore', 'Islamiah Institute of Technology'], state: 'Karnataka', city: 'Bengaluru', affiliatedUniversity: 'VTU',
    courses: [
      { courseId: 'ISLAMIA-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.', intake: 60, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 120000 },
    ],
    isVerified: true },
  { name: 'M.V.J. College of Engineering', aliasNames: ['MVJCE'], state: 'Karnataka', city: 'Bengaluru', affiliatedUniversity: 'VTU',
    courses: [
      { courseId: 'MVJCE-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.', intake: 120, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 180000 },
    ],
    bannerImage: 'https://upload.wikimedia.org/wikipedia/commons/thumb/e/ea/MVJ_College_of_Engineering.jpg/250px-MVJ_College_of_Engineering.jpg',
    isVerified: true },
  { name: 'Sir M. Visvesvaraya Institute of Technology', aliasNames: ['Sir MVIT'], state: 'Karnataka', city: 'Bengaluru', affiliatedUniversity: 'VTU',
    courses: [
      { courseId: 'MVIT-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.', intake: 120, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 170000 },
    ],
    isVerified: true },
  { name: 'Ghousia Engineering College', aliasNames: ['GCE Ramanagara'], state: 'Karnataka', city: 'Ramanagara', affiliatedUniversity: 'VTU',
    courses: [
      { courseId: 'GCE-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.', intake: 60, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 110000 },
    ],
    isVerified: true },
  { name: 'S.J.C. Institute of Technology', aliasNames: ['SJCIT'], state: 'Karnataka', city: 'Chickballapur', affiliatedUniversity: 'VTU',
    courses: [
      { courseId: 'SJCIT-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.', intake: 120, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 115000 },
    ],
    bannerImage: 'https://upload.wikimedia.org/wikipedia/commons/thumb/f/ff/SJC-Institute-of-Technology.jpg/250px-SJC-Institute-of-Technology.jpg',
    isVerified: true },
  { name: 'Dr. T. Thimmaiah Institute of Technology', aliasNames: ['Dr. TTIT', 'KGF Institute of Technology'], state: 'Karnataka', city: 'KGF',
    courses: [
      { courseId: 'TTIT-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.', intake: 60, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 100000 },
    ],
    bannerImage: 'https://upload.wikimedia.org/wikipedia/commons/thumb/0/02/Dr_T_Thimmaiah_Institute_of_Technology_-_K.G.F.jpg/250px-Dr_T_Thimmaiah_Institute_of_Technology_-_K.G.F.jpg',
    isVerified: true },
  { name: 'Siddaganga Institute of Technology', aliasNames: ['SIT Tumakuru'], state: 'Karnataka', city: 'Tumakuru', affiliatedUniversity: 'VTU',
    accreditation: { nirfRank: 101 },
    courses: [
      { courseId: 'SIT-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.', intake: 180, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 160000 },
    ],
    isVerified: true },
  { name: 'Sri Siddhartha Institute of Technology', aliasNames: ['SSIT Tumakuru'], state: 'Karnataka', city: 'Tumakuru',
    courses: [
      { courseId: 'SSIT-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.', intake: 120, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 140000 },
    ],
    bannerImage: 'https://upload.wikimedia.org/wikipedia/commons/thumb/1/14/Post_Graduate_Block_SSIT%2C_Tumkur.JPG/250px-Post_Graduate_Block_SSIT%2C_Tumkur.JPG',
    isVerified: true },
  { name: 'Kalpataru Institute of Technology', aliasNames: ['KIT Tiptur'], state: 'Karnataka', city: 'Tiptur', affiliatedUniversity: 'VTU',
    courses: [
      { courseId: 'KIT-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.', intake: 60, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 100000 },
    ],
    isVerified: true },
  { name: 'JSS Science and Technology University', aliasNames: ['JSS STU', 'SJCE Mysuru'], state: 'Karnataka', city: 'Mysuru',
    courses: [
      { courseId: 'JSSSTU-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.', intake: 180, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 175000 },
    ],
    isVerified: true },
  { name: 'PES College of Engineering', aliasNames: ['PESCE Mandya'], state: 'Karnataka', city: 'Mandya', affiliatedUniversity: 'VTU',
    accreditation: { naac: 'A' },
    courses: [
      { courseId: 'PESCE-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.', intake: 120, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 130000 },
    ],
    bannerImage: 'https://upload.wikimedia.org/wikipedia/commons/thumb/c/c2/Pesce_college.JPG/250px-Pesce_college.JPG',
    isVerified: true },
  { name: 'Malnad College of Engineering', aliasNames: ['MCE Hassan'], state: 'Karnataka', city: 'Hassan', affiliatedUniversity: 'VTU',
    courses: [
      { courseId: 'MCE-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.', intake: 120, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 140000 },
    ],
    bannerImage: 'https://upload.wikimedia.org/wikipedia/commons/thumb/7/7e/Malnad_College_of_Engineering_Main_Block_at_Twilight.jpg/250px-Malnad_College_of_Engineering_Main_Block_at_Twilight.jpg',
    isVerified: true },
  { name: 'Tontadarya College of Engineering', aliasNames: ['TCE Gadag'], state: 'Karnataka', city: 'Gadag', affiliatedUniversity: 'VTU',
    courses: [
      { courseId: 'TCE-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.', intake: 60, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 95000 },
    ],
    isVerified: true },
  { name: 'Maratha Mandal Engineering College', aliasNames: ['MMEC Belagavi'], state: 'Karnataka', city: 'Belagavi', affiliatedUniversity: 'VTU',
    courses: [
      { courseId: 'MMEC-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.', intake: 60, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 100000 },
    ],
    isVerified: true },
  { name: 'KLE Technological University', aliasNames: ['KLE Tech', 'BVBCET'], state: 'Karnataka', city: 'Hubballi',
    courses: [
      { courseId: 'KLETECH-CSE', name: 'Computer Science Engineering', degreeType: 'B.E.', intake: 180, examsAccepted: ['KCET', 'COMEDK'], feePerYear: 210000 },
    ],
    bannerImage: 'https://upload.wikimedia.org/wikipedia/en/thumb/c/c9/KLE_Technological_University_Logo.png/250px-KLE_Technological_University_Logo.png',
    isVerified: true },
];

const SAMPLE_CUTOFFS = [
  { collegeId: '', courseId: 'RVCE-CSE', examCode: 'KCET', year: 2025, round: 1, category: 'General', openingRank: 1200, closingRank: 4950, source: 'official' },
  { collegeId: '', courseId: 'RVCE-CSE', examCode: 'KCET', year: 2024, round: 1, category: 'General', openingRank: 1100, closingRank: 5200, source: 'official' },
  { collegeId: '', courseId: 'RVCE-CSE', examCode: 'KCET', year: 2023, round: 1, category: 'General', openingRank: 1300, closingRank: 5500, source: 'official' },
  { collegeId: '', courseId: 'BMS-CSE', examCode: 'KCET', year: 2025, round: 1, category: 'General', openingRank: 2000, closingRank: 6200, source: 'official' },
  { collegeId: '', courseId: 'PES-CSE', examCode: 'KCET', year: 2025, round: 1, category: 'General', openingRank: 800, closingRank: 3500, source: 'official' },
];

async function seed() {
  await mongoose.connect(MONGO_URI);
  console.log('Connected to', MONGO_URI);

  // Seed exams
  const examsColl = mongoose.connection.collection('exams');
  await examsColl.deleteMany({});
  await examsColl.insertMany(EXAMS);
  console.log(`Seeded ${EXAMS.length} exams`);

  // Seed colleges
  const collegesColl = mongoose.connection.collection('colleges');
  await collegesColl.deleteMany({});
  const insertedColleges = await collegesColl.insertMany(COLLEGES);
  console.log(`Seeded ${COLLEGES.length} colleges`);

  // Seed cutoffs (link to first college for RVCE cutoffs)
  const rvceId = insertedColleges.insertedIds[0].toString();
  const bmsId = insertedColleges.insertedIds[1].toString();
  const pesId = insertedColleges.insertedIds[3].toString();

  const cutoffs = SAMPLE_CUTOFFS.map(c => {
    if (c.courseId.startsWith('RVCE')) return { ...c, collegeId: rvceId };
    if (c.courseId.startsWith('BMS')) return { ...c, collegeId: bmsId };
    if (c.courseId.startsWith('PES')) return { ...c, collegeId: pesId };
    return c;
  });

  const cutoffsColl = mongoose.connection.collection('cutoffs');
  await cutoffsColl.deleteMany({});
  await cutoffsColl.insertMany(cutoffs);
  console.log(`Seeded ${cutoffs.length} cutoffs`);

  // Seed sample scholarships
  const scholarshipsColl = mongoose.connection.collection('scholarships');
  await scholarshipsColl.deleteMany({});
  await scholarshipsColl.insertMany([
    { name: 'National Merit-cum-Means Scholarship', provider: 'government', description: 'For meritorious students from economically weaker sections.',
      eligibility: { categories: ['General', 'OBC', 'SC', 'ST', 'EWS'], maxIncome: 800000, states: ['Karnataka'], exams: ['KCET'] },
      awardAmount: { type: 'fixed', value: 50000 }, applicationDeadline: new Date('2026-09-15'), isActive: true },
    { name: 'Karnataka SC/ST Scholarship', provider: 'government', description: 'Full fee waiver for SC/ST students.',
      eligibility: { categories: ['SC', 'ST'], states: ['Karnataka'], exams: ['KCET', 'COMEDK'] },
      awardAmount: { type: 'percentage', value: 100 }, applicationDeadline: new Date('2026-10-01'), isActive: true },
  ]);
  console.log('Seeded 2 scholarships');

  await mongoose.disconnect();
  console.log('Seed complete.');
}

seed().catch(err => { console.error(err); process.exit(1); });
