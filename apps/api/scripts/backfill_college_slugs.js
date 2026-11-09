#!/usr/bin/env node
/**
 * Backfills `slug` on colleges that are missing one.
 *
 * `slug` is required by the College schema and is what several pages link
 * with (/colleges/<slug>), but colleges written through the raw-collection
 * seed path (src/database/seed.ts inserts with collection.insertMany, which
 * bypasses Mongoose validation) could be stored without it — e.g. the 25
 * flagship seed colleges (RVCE, BMSCE, MSRIT, PES …). Those links rendered
 * as /colleges/undefined.
 *
 * Idempotent and additive: it only $sets `slug` where it is absent/null/"",
 * never changes an existing slug, and never touches any other field.
 *
 * Usage (dry run — prints what would change):
 *   MONGO_URI=mongodb://127.0.0.1:27017/career-compass-dev node scripts/backfill_college_slugs.js
 * Apply:
 *   MONGO_URI=... node scripts/backfill_college_slugs.js --apply
 * (Falls back to MONGO_URI from apps/api/.env when not set in the shell.)
 */
const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');
const { slugifyCollegeName } = require('./lib/college-slug');

function mongoUriFromEnvFile() {
  const envPath = path.resolve(__dirname, '../.env');
  if (!fs.existsSync(envPath)) return undefined;
  const line = fs.readFileSync(envPath, 'utf8').split('\n').find(l => l.startsWith('MONGO_URI='));
  return line ? line.slice('MONGO_URI='.length).trim() : undefined;
}

async function main() {
  const apply = process.argv.includes('--apply');
  const uri = process.env.MONGO_URI || mongoUriFromEnvFile();
  if (!uri) throw new Error('Set MONGO_URI (or apps/api/.env MONGO_URI).');

  await mongoose.connect(uri);
  const colleges = mongoose.connection.collection('colleges');
  const missing = await colleges
    .find({ $or: [{ slug: { $exists: false } }, { slug: null }, { slug: '' }] }, { projection: { name: 1, collegeId: 1 } })
    .toArray();
  const taken = new Set(
    (await colleges.distinct('slug', { slug: { $type: 'string', $ne: '' } })).map(s => s.toLowerCase()),
  );

  console.log(`${uri.replace(/\/\/[^@]*@/, '//***@')}: ${missing.length} college(s) missing a slug.`);
  let updated = 0;
  for (const c of missing) {
    let slug = slugifyCollegeName(c.name || '');
    if (!slug) slug = (c.collegeId || String(c._id)).toLowerCase();
    if (taken.has(slug)) slug = `${(c.collegeId || String(c._id)).toLowerCase()}-${slug}`;
    taken.add(slug);
    console.log(`  ${c.collegeId || c._id}  ${c.name}  ->  ${slug}`);
    if (apply) {
      const res = await colleges.updateOne(
        { _id: c._id, $or: [{ slug: { $exists: false } }, { slug: null }, { slug: '' }] },
        { $set: { slug } },
      );
      updated += res.modifiedCount;
    }
  }
  console.log(apply ? `Updated ${updated} college(s).` : 'Dry run only — re-run with --apply to write.');
  await mongoose.disconnect();
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
