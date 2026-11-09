import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Connection, Model } from 'mongoose';
import { ScholarshipRepository } from '../../src/modules/scholarships/repositories/scholarship.repository';
import { Scholarship, ScholarshipDocument, ScholarshipSchema } from '../../src/modules/scholarships/models/scholarship.model';

jest.setTimeout(60_000);

describe('ScholarshipRepository.findMatching — category handling', () => {
  let mongod: MongoMemoryServer;
  let connection: Connection;
  let repo: ScholarshipRepository;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    connection = (await mongoose.connect(mongod.getUri())).connection;
    const model = connection.model(Scholarship.name, ScholarshipSchema) as unknown as Model<ScholarshipDocument>;
    repo = new ScholarshipRepository(model);
    const future = new Date(Date.now() + 30 * 24 * 3600 * 1000);
    const base = { provider: 'government', isActive: true, applicationDeadline: future, awardAmount: { type: 'fixed', value: 1000 } };
    await model.create([
      { ...base, name: 'Open to all', eligibility: { categories: ['General', 'OBC', 'SC', 'ST'], exams: ['KCET'] } },
      { ...base, name: 'GM wording only', eligibility: { categories: ['GM'], exams: ['KCET'] } },
      { ...base, name: 'SC only', eligibility: { categories: ['SC'], exams: ['KCET'] } },
      { ...base, name: 'Unrestricted', eligibility: { categories: [], exams: ['KCET'] } },
    ]);
  });

  afterAll(async () => {
    if (connection) await mongoose.disconnect();
    if (mongod) await mongod.stop();
  });

  const names = async (category?: string) =>
    (await repo.findMatching({ category, examCodes: ['KCET'] })).map(s => s.name).sort();

  it('does not match category-restricted schemes when the category is unknown', async () => {
    expect(await names(undefined)).toEqual(['GM wording only', 'Open to all', 'Unrestricted']);
  });

  it('treats GM and General as the same open category', async () => {
    expect(await names('GM')).toEqual(['GM wording only', 'Open to all']);
    expect(await names('General')).toEqual(['GM wording only', 'Open to all']);
  });

  it('still matches reserved-category schemes for that category', async () => {
    expect(await names('SC')).toEqual(['Open to all', 'SC only']);
  });
});
