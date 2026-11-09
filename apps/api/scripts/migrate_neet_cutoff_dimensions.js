const mongoose = require('mongoose');

async function main() {
  const uri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/career-compass-dev';
  await mongoose.connect(uri);
  const collection = mongoose.connection.collection('cutoffs');
  const oldIndex = 'collegeId_1_courseId_1_examCode_1_category_1_year_-1_round_1';
  const indexes = await collection.indexes();
  if (indexes.some(index => index.name === oldIndex)) await collection.dropIndex(oldIndex);
  await collection.createIndex(
    { collegeId: 1, courseId: 1, examCode: 1, counsellingAuthority: 1, quota: 1, category: 1, year: -1, round: 1 },
    { unique: true, name: 'college_exam_authority_quota_category_history_unique' },
  );
  console.log('Cutoff uniqueness now includes counselling authority and quota.');
}

main().catch(error => { console.error(error.message); process.exitCode = 1; })
  .finally(async () => { await mongoose.disconnect(); });
