// Read-only category inventory for the prediction pipeline. This script never
// writes to MongoDB and refuses to query any database except career-compass-dev.
const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');

const root = path.resolve(__dirname, '..');
const envFile = path.join(root, '.env');
const envLine = fs.existsSync(envFile)
  ? fs.readFileSync(envFile, 'utf8').split(/\r?\n/).find((line) => /^\s*MONGO_URI=/.test(line))
  : undefined;
const uri = process.env.MONGO_URI || envLine?.replace(/^\s*MONGO_URI=/, '').trim().replace(/^['"]|['"]$/g, '');

function safeTarget(value) {
  const parsed = new URL(value);
  return `${parsed.hostname}:${parsed.port || '27017'}/${parsed.pathname.replace(/^\//, '')}`;
}

async function main() {
  if (!uri) throw new Error('MONGO_URI is not configured in the environment or apps/api/.env.');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000, readPreference: 'primaryPreferred' });
  const db = mongoose.connection.db;
  if (db.databaseName !== 'career-compass-dev') {
    throw new Error(`Connected database is ${db.databaseName}; expected career-compass-dev. No queries were run.`);
  }

  const cutoffs = db.collection('cutoffs');
  const report = {
    generatedAt: new Date().toISOString(),
    connection: { status: 'connected', mode: 'persistent', target: safeTarget(uri), database: db.databaseName },
    totalCutoffs: await cutoffs.countDocuments({}),
    totalsByExam: await cutoffs.aggregate([
      { $group: { _id: '$examCode', total: { $sum: 1 }, verified: { $sum: { $cond: [{ $eq: ['$status', 'verified'] }, 1, 0] } } } },
      { $sort: { _id: 1 } },
    ]).toArray(),
    categoriesByExam: await cutoffs.aggregate([
      { $group: { _id: { examCode: '$examCode', category: '$category', status: '$status' }, records: { $sum: 1 }, colleges: { $addToSet: '$collegeId' } } },
      { $project: { _id: 1, records: 1, uniqueColleges: { $size: '$colleges' } } },
      { $sort: { '_id.examCode': 1, '_id.category': 1, '_id.status': 1 } },
    ]).toArray(),
    categoryYearRoundCourse: await cutoffs.aggregate([
      { $group: { _id: { examCode: '$examCode', category: '$category', year: '$year', round: '$round', courseId: '$courseId', status: '$status' }, records: { $sum: 1 }, colleges: { $addToSet: '$collegeId' } } },
      { $project: { _id: 1, records: 1, uniqueColleges: { $size: '$colleges' } } },
      { $sort: { '_id.examCode': 1, '_id.category': 1, '_id.year': 1, '_id.round': 1, '_id.courseId': 1 } },
    ]).toArray(),
    sourceDimensionValues: await cutoffs.aggregate([
      { $project: { examCode: 1, metadata: { $objectToArray: { $ifNull: ['$metadata', {}] } } } },
      { $unwind: '$metadata' },
      { $match: { 'metadata.k': /gender|quota|reservation|seat|phase/i } },
      { $group: { _id: { examCode: '$examCode', field: '$metadata.k', value: '$metadata.v' }, records: { $sum: 1 } } },
      { $sort: { '_id.examCode': 1, '_id.field': 1, '_id.value': 1 } },
    ]).toArray(),
    schema: {
      cutoffCategoryField: 'category',
      explicitDimensions: ['collegeId', 'courseId', 'examCode', 'year', 'round', 'category', 'closingRank', 'source', 'status', 'metadata'],
      note: 'Gender, quota, and source seat dimensions are reported only when present in metadata; no category equivalence is inferred across exams.',
    },
    safety: 'Read-only: no insert, update, delete, index creation, or database-side writes are performed.',
  };

  const reportDirectory = path.join(root, 'data', 'comedk-sources');
  fs.mkdirSync(reportDirectory, { recursive: true });
  const timestamp = report.generatedAt.replace(/[:.]/g, '-');
  const reportPath = path.join(reportDirectory, `prediction-category-audit-${timestamp}.json`);
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
  console.log(JSON.stringify({ reportPath, connection: report.connection, totalCutoffs: report.totalCutoffs, totalsByExam: report.totalsByExam, categoriesByExam: report.categoriesByExam }, null, 2));
}

main()
  .catch((error) => {
    // Mongoose connection messages can contain a URI. Never print the raw error.
    const message = String(error?.message || 'Unknown audit failure').replace(/(mongodb(?:\+srv)?:\/\/)[^\s@]+@/gi, '$1[REDACTED]@');
    console.error(`Read-only prediction category audit failed: ${message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  });
