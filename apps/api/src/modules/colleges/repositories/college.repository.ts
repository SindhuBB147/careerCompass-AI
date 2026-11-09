import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import { College, CollegeDocument, Course, GalleryItem, PlacementEntry, StudentReview } from '../models/college.model';
import { AuditLog, AuditLogDocument } from '../models/audit-log.model';
import { buildCollegeLocationSuggestions, CollegeLocationFields, CollegeLocationSuggestion } from '../utils/college-location.util';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Name matcher that ignores punctuation and spacing between characters, so
 * "RV College", "rv college" and "R.V. College" all match the stored name
 * "R.V. College of Engineering" (and "BMS" matches "B.M.S."). Only letters
 * and digits from the query are kept; between each one we allow any run of
 * spaces, dots, apostrophes, ampersands or hyphens.
 */
export function buildLooseNameRegExp(query: string): RegExp | null {
  const chars = query.toLowerCase().replace(/[^a-z0-9]/g, '').split('');
  if (chars.length < 2) return null;
  return new RegExp(chars.map(escapeRegExp).join("[\\s.'’&-]*"), 'i');
}

/** Lowercase, drop dots/apostrophes ("R.V." -> "rv"), '&' -> "and", collapse everything else to single spaces. */
export function normalizeForMention(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’.]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const COMMON_SHORT_WORDS = new Set(['the', 'and', 'for', 'can', 'get', 'how', 'what', 'who', 'are', 'cse', 'ise', 'ece', 'eee', 'kea', 'cet', 'all', 'any', 'one', 'two']);

export interface CollegeSearchFilters {
  includeArchived?: boolean;
  q?: string;
  state?: string;
  city?: string;
  district?: string;
  collegeType?: string;
  branch?: string;
  discipline?: string;
  examCode?: string;
  minFee?: number;
  maxFee?: number;
  maxNirf?: number;
  naac?: string;
  nbaOnly?: boolean;
  aicteApproved?: boolean;
  hostelAvailable?: boolean;
  sortBy?: 'nirf' | 'fees' | 'placement' | 'name' | 'rating';
  sortOrder?: 'asc' | 'desc';
  page: number;
  limit: number;
}

export interface CollegeFacets {
  cities: string[];
  districts: string[];
  collegeTypes: string[];
  naacGrades: string[];
  branches: string[];
  disciplines: string[];
}

@Injectable()
export class CollegeRepository {
  constructor(
    @InjectModel(College.name) private readonly model: Model<CollegeDocument>,
    @InjectModel(AuditLog.name) private readonly auditModel: Model<AuditLogDocument>,
  ) {}

  async search(f: CollegeSearchFilters) {
    const q: FilterQuery<CollegeDocument> = {};
    if (!f.includeArchived) q.status = { $ne: 'archived' };
    const query = f.q?.trim();
    if (query) {
      const term = new RegExp(escapeRegExp(query), 'i');
      const looseName = buildLooseNameRegExp(query);
      q.$or = [
        { name: term },
        { aliasNames: term },
        ...(looseName ? [{ name: looseName }, { aliasNames: looseName }] : []),
        { city: term },
        { district: term },
        { state: term },
        { collegeId: term },
        { collegeType: term },
        { 'courses.name': term },
        { 'courses.discipline': term },
      ];
    }
    if (f.state?.trim()) q.state = { $regex: new RegExp(`^${escapeRegExp(f.state.trim())}$`, 'i') };
    if (f.city?.trim()) q.city = new RegExp(escapeRegExp(f.city.trim()), 'i');
    if (f.district?.trim()) {
      const district = new RegExp(escapeRegExp(f.district.trim()), 'i');
      q.$and = (q.$and ?? []).concat([
        { $or: [{ district }, { district: { $in: [null, ''] }, city: district }] },
      ]);
    }
    if (f.collegeType) {
      const types = f.collegeType.split(',').map(t => t.trim()).filter(Boolean);
      q.collegeType = types.length > 1
        ? { $in: types.map(t => new RegExp(`^${escapeRegExp(t)}$`, 'i')) }
        : { $regex: new RegExp(`^${escapeRegExp(types[0] ?? '')}$`, 'i') };
    }
    if (f.branch?.trim()) q['courses.name'] = new RegExp(escapeRegExp(f.branch.trim()), 'i');
    if (f.discipline) {
      if (f.discipline.toLowerCase() === 'engineering') {
        q.$and = (q.$and ?? []).concat([
          { $or: [{ 'courses.discipline': { $regex: /^engineering$/i } }, { 'courses.discipline': null }] },
        ]);
      } else {
        q['courses.discipline'] = { $regex: new RegExp(`^${escapeRegExp(f.discipline)}$`, 'i') };
      }
    }
    if (f.examCode) q['courses.examsAccepted'] = f.examCode.toUpperCase();
    if (f.minFee !== undefined || f.maxFee !== undefined) {
      // totalAnnualFee 0 means "not disclosed" (the card renders it that
      // way), so a fee-range filter must not treat those colleges as free.
      q['feeBreakdown.totalAnnualFee'] = { $gt: 0 };
      if (f.minFee !== undefined) q['feeBreakdown.totalAnnualFee'].$gte = f.minFee;
      if (f.maxFee !== undefined) q['feeBreakdown.totalAnnualFee'].$lte = f.maxFee;
    }
    if (f.maxNirf !== undefined) q['accreditation.nirfRank'] = { $gt: 0, $lte: f.maxNirf };
    if (f.naac) q['accreditation.naac'] = { $regex: new RegExp(`^${escapeRegExp(f.naac)}$`, 'i') };
    if (f.nbaOnly) q['accreditation.nbaCourses.0'] = { $exists: true };
    if (f.aicteApproved !== undefined) q.aicteApproved = f.aicteApproved;
    if (f.hostelAvailable) {
      q.$and = (q.$and ?? []).concat([
        { $or: [{ 'hostelInfo.boysHostel': true }, { 'hostelInfo.girlsHostel': true }] },
      ]);
    }
    const order = f.sortOrder === 'desc' ? -1 : 1;
    const skip = (f.page - 1) * f.limit;

    // Sorts on sparse numeric fields go through a computed key so colleges
    // *without* the value always sort last. Plain find().sort() got this
    // wrong: MongoDB orders missing/null first ascending, so "Best NIRF
    // Rank" (the default) filled page 1 with unranked colleges and buried
    // RVCE, PES, MSRIT…; "Lowest fee" listed undisclosed (0) fees first; and
    // "Highest placement" sorted on medianPackage, which almost no record
    // has (the data uses averagePackage), so it was effectively unsorted.
    const sortKey = this.buildSortKey(f.sortBy, order);
    if (sortKey) {
      const [page, totalResults] = await Promise.all([
        this.model.aggregate<{ _id: Types.ObjectId }>([
          { $match: q },
          { $addFields: { __sortValue: sortKey.value } },
          {
            $addFields: {
              __missingSortKey: { $cond: [{ $and: [{ $isNumber: '$__sortValue' }, { $gt: ['$__sortValue', 0] }] }, 0, 1] },
            },
          },
          { $sort: { __missingSortKey: 1, __sortValue: sortKey.direction, name: 1, _id: 1 } },
          { $skip: skip },
          { $limit: f.limit },
          { $project: { _id: 1 } },
        ]).exec(),
        this.model.countDocuments(q).exec(),
      ]);
      const ids = page.map(p => p._id);
      const docs = await this.model.find({ _id: { $in: ids } }).exec();
      const byId = new Map(docs.map(d => [String(d._id), d]));
      const results = ids.map(id => byId.get(String(id))).filter((d): d is NonNullable<typeof d> => !!d);
      return { results, totalResults };
    }

    const sort: Record<string, 1 | -1> = {};
    if (f.sortBy === 'rating') sort.rating = -1;
    // Stable tiebreakers — without them, ties page non-deterministically
    // and rows can repeat or go missing between pages.
    sort.name = 1;
    sort._id = 1;
    const [results, totalResults] = await Promise.all([
      this.model.find(q).sort(sort).skip(skip).limit(f.limit).exec(),
      this.model.countDocuments(q).exec(),
    ]);
    return { results, totalResults };
  }

  /** Aggregation expression + direction for sorts whose field can be absent. */
  private buildSortKey(
    sortBy: CollegeSearchFilters['sortBy'],
    order: 1 | -1,
  ): { value: unknown; direction: 1 | -1 } | null {
    if (sortBy === 'nirf') return { value: '$accreditation.nirfRank', direction: 1 };
    if (sortBy === 'fees') return { value: '$feeBreakdown.totalAnnualFee', direction: order };
    if (sortBy === 'placement') {
      // Best package across the recorded placement years, preferring the
      // median where a record has one and the average otherwise.
      return {
        value: {
          $max: {
            $map: {
              input: { $ifNull: ['$placementSummary', []] },
              as: 'p',
              in: { $ifNull: ['$$p.medianPackage', '$$p.averagePackage'] },
            },
          },
        },
        direction: -1,
      };
    }
    return null;
  }

  async getFacets(examCode?: string): Promise<CollegeFacets> {
    const match: FilterQuery<CollegeDocument> = examCode ? { 'courses.examsAccepted': examCode.toUpperCase() } : {};
    const courseMatch: Record<string, unknown> = examCode ? { 'courses.examsAccepted': examCode.toUpperCase() } : {};
    const [cities, districts, collegeTypes, naacGrades, courseFacets] = await Promise.all([
      this.model.distinct('city', match).exec(),
      this.model.distinct('district', { ...match, district: { $ne: null } }).exec(),
      this.model.distinct('collegeType', match).exec(),
      this.model.distinct('accreditation.naac', { ...match, 'accreditation.naac': { $ne: null } }).exec(),
      this.model.aggregate([
        { $match: match },
        { $unwind: '$courses' },
        ...(Object.keys(courseMatch).length ? [{ $match: courseMatch }] : []),
        { $group: { _id: null, branches: { $addToSet: '$courses.name' }, disciplines: { $addToSet: '$courses.discipline' } } },
      ]).exec(),
    ]);
    return {
      cities: (cities as unknown as string[]).sort(),
      districts: (districts as unknown as string[]).sort(),
      collegeTypes: (collegeTypes as unknown as string[]).sort(),
      naacGrades: (naacGrades as unknown as string[]).sort(),
      branches: ((courseFacets[0]?.branches ?? []) as string[]).sort(),
      disciplines: ((courseFacets[0]?.disciplines ?? []) as string[]).filter(Boolean).sort(),
    };
  }

  async getLocationSuggestions(): Promise<CollegeLocationSuggestion[]> {
    const records = await this.model.find({ status: { $ne: 'archived' } })
      .select('_id collegeId city district contact.address contact.googleMapQuery')
      .lean()
      .exec();
    return buildCollegeLocationSuggestions(records as CollegeLocationFields[]);
  }

  findByExamAndDiscipline(examCode: string) {
    return this.model.find({ isVerified: true, 'courses.examsAccepted': examCode.toUpperCase() }).exec();
  }

  async findById(id: string) {
    if (id.match(/^[0-9a-fA-F]{24}$/)) {
      return this.model.findById(id).exec();
    }
    if (id.match(/^[A-Z]\d{3,}$/i)) {
      const upper = id.toUpperCase();
      const byCollegeId = await this.model.findOne({ collegeId: upper }).exec();
      if (byCollegeId) return byCollegeId;
      const byAltCode = await this.model.findOne({ 'alternateAdmissionCodes.code': upper }).exec();
      if (byAltCode) return byAltCode;
    }
    return this.model.findOne({ slug: id.toLowerCase() }).exec();
  }

  private mentionIndex: { builtAt: number; entries: { id: string; phrase: string }[] } | null = null;

  /**
   * Colleges whose name or short alias appears inside free text such as an
   * AI Counsellor question ("closing rank for CSE at RV College of
   * Engineering?", "is RVCE better than BMSCE?"). search() can't do this —
   * it matches the *whole* query string against names. Punctuation and
   * spacing are normalised on both sides ("R.V." ≡ "RV"), the longest
   * (most specific) phrase wins, and address-like aliases are ignored.
   */
  async findMentionedInText(text: string, limit = 3) {
    const normalized = ` ${normalizeForMention(text)} `;
    if (normalized.trim().length < 3) return [];
    const index = await this.getMentionIndex();
    const best = new Map<string, number>();
    for (const { id, phrase } of index) {
      if (normalized.includes(` ${phrase} `) && phrase.length > (best.get(id) ?? 0)) best.set(id, phrase.length);
    }
    const ids = [...best.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([id]) => id);
    if (!ids.length) return [];
    const docs = await this.model.find({ _id: { $in: ids } }).exec();
    const byId = new Map(docs.map(d => [String(d._id), d]));
    return ids.map(id => byId.get(id)).filter((d): d is NonNullable<typeof d> => !!d);
  }

  private async getMentionIndex() {
    if (this.mentionIndex && Date.now() - this.mentionIndex.builtAt < 5 * 60_000) return this.mentionIndex.entries;
    const rows = await this.model
      .find({ status: { $ne: 'archived' } }, { name: 1, aliasNames: 1 })
      .lean<{ _id: Types.ObjectId; name: string; aliasNames?: string[] }[]>()
      .exec();
    const entries: { id: string; phrase: string }[] = [];
    for (const row of rows) {
      const id = String(row._id);
      const phrases = [row.name, ...(row.aliasNames ?? []).filter(a => a && a.length <= 60 && !a.includes(','))];
      for (const p of phrases) {
        const phrase = normalizeForMention(p);
        // Very short aliases ("IT", "MC") would match ordinary words.
        if (phrase.length >= 4 || (phrase.length >= 3 && /\d|[a-z]{3}/.test(phrase) && !COMMON_SHORT_WORDS.has(phrase))) {
          entries.push({ id, phrase });
        }
      }
    }
    this.mentionIndex = { builtAt: Date.now(), entries };
    return entries;
  }

  findBySlug(slug: string) {
    return this.model.findOne({ slug: slug.toLowerCase() }).exec();
  }

  findByIds(ids: string[]) {
    const codeIds = ids.filter(i => i.match(/^[A-Z]\d{3,}$/i)).map(i => i.toUpperCase());
    const objectIdStrings = ids.filter(i => i.match(/^[0-9a-fA-F]{24}$/));
    const objectIds = objectIdStrings.map(i => new Types.ObjectId(i));
    return this.model.find({
      $or: [
        { _id: { $in: objectIds } },
        ...(codeIds.length ? [{ collegeId: { $in: codeIds } }, { 'alternateAdmissionCodes.code': { $in: codeIds } }] : []),
        { slug: { $in: ids } },
      ],
    }).exec();
  }

  findByNameAndState(name: string, state: string) {
    return this.model.findOne({ name, state }).exec();
  }

  findByCollegeId(collegeId: string) {
    return this.model.findOne({ collegeId: collegeId.toUpperCase() }).exec();
  }

  create(fields: Partial<College>) {
    const slug = fields.slug || fields.name?.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || `college-${Date.now()}`;
    return this.model.create({ ...fields, slug, isVerified: true });
  }

  update(id: string, fields: Partial<College>) {
    return this.model.findByIdAndUpdate(id, { $set: fields }, { new: true }).exec();
  }

  delete(id: string) {
    return this.model.findByIdAndDelete(id).exec();
  }

  archive(id: string) {
    return this.model.findByIdAndUpdate(id, { $set: { status: 'archived', archivedAt: new Date() } }, { new: true }).exec();
  }

  restore(id: string) {
    return this.model.findByIdAndUpdate(id, { $set: { status: 'active', archivedAt: null } }, { new: true }).exec();
  }

  exists(id: string) {
    // Cutoff rows are keyed by the college's ObjectId string, so only a
    // well-formed ObjectId can match. Anything else (a slug, a typo'd link)
    // is simply "not found" — querying _id with it would throw a CastError
    // and surface as a 500.
    if (!/^[0-9a-fA-F]{24}$/.test(id)) return Promise.resolve(null);
    return this.model.exists({ _id: id });
  }

  addReview(collegeId: string, review: StudentReview) {
    return this.model.findByIdAndUpdate(
      collegeId,
      { $push: { reviewsList: review }, $inc: { reviewsCount: 1 } },
      { new: true }
    ).exec();
  }

  addCourseIfNotExists(id: string, course: Course) {
    return this.model.findOneAndUpdate(
      { _id: id, 'courses.courseId': { $ne: course.courseId } },
      { $push: { courses: course } }, { new: true },
    ).exec();
  }

  findCourse(collegeId: string, courseId: string) {
    return this.model.findOne({ _id: collegeId, 'courses.courseId': courseId }, { 'courses.$': 1 }).exec();
  }

  updateCourse(collegeId: string, courseId: string, patch: Partial<Course>) {
    const set: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) if (v !== undefined) set[`courses.$.${k}`] = v;
    return this.model.findOneAndUpdate({ _id: collegeId, 'courses.courseId': courseId }, { $set: set }, { new: true }).exec();
  }

  removeCourse(collegeId: string, courseId: string) {
    return this.model.findByIdAndUpdate(collegeId, { $pull: { courses: { courseId } } }, { new: true }).exec();
  }

  updateCourseFee(collegeId: string, courseId: string, feePerYear: number) {
    return this.model.findOneAndUpdate(
      { _id: collegeId, 'courses.courseId': courseId },
      { $set: { 'courses.$.feePerYear': feePerYear } },
      { new: true },
    ).exec();
  }

  updateSeatMatrix(collegeId: string, courseId: string, seatMatrix: unknown) {
    return this.model.findOneAndUpdate(
      { _id: collegeId, 'courses.courseId': courseId },
      { $set: { 'courses.$.seatMatrix': seatMatrix } },
      { new: true },
    ).exec();
  }

  addPlacementIfNotExists(id: string, entry: PlacementEntry) {
    return this.model.findOneAndUpdate(
      { _id: id, 'placementSummary.year': { $ne: entry.year } },
      { $push: { placementSummary: entry } }, { new: true },
    ).exec();
  }

  findPlacementByYear(collegeId: string, year: number) {
    return this.model.findOne({ _id: collegeId, 'placementSummary.year': year }, { 'placementSummary.$': 1 }).exec();
  }

  updatePlacement(collegeId: string, year: number, patch: Partial<PlacementEntry>) {
    const set: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) if (v !== undefined) set[`placementSummary.$.${k}`] = v;
    return this.model.findOneAndUpdate({ _id: collegeId, 'placementSummary.year': year }, { $set: set }, { new: true }).exec();
  }

  addGalleryImage(collegeId: string, item: GalleryItem) {
    return this.model.findByIdAndUpdate(collegeId, { $push: { gallery: item } }, { new: true }).exec();
  }

  findGalleryImage(collegeId: string, imageId: string) {
    return this.model.findOne({ _id: collegeId, 'gallery.id': imageId }, { 'gallery.$': 1 }).exec();
  }

  updateGalleryImage(collegeId: string, imageId: string, patch: Partial<GalleryItem>) {
    const set: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) if (v !== undefined) set[`gallery.$.${k}`] = v;
    return this.model.findOneAndUpdate({ _id: collegeId, 'gallery.id': imageId }, { $set: set }, { new: true }).exec();
  }

  removeGalleryImage(collegeId: string, imageId: string) {
    return this.model.findByIdAndUpdate(collegeId, { $pull: { gallery: { id: imageId } } }, { new: true }).exec();
  }

  async setPrimaryImage(collegeId: string, imageId: string, url: string) {
    await this.model.updateOne({ _id: collegeId }, { $set: { 'gallery.$[].isPrimary': false } }).exec();
    return this.model.findOneAndUpdate(
      { _id: collegeId, 'gallery.id': imageId },
      { $set: { bannerImage: url, 'gallery.$.isPrimary': true, 'gallery.$.verificationStatus': 'verified' } },
      { new: true },
    ).exec();
  }

  async reorderGallery(collegeId: string, orderedIds: string[]) {
    const ops = orderedIds.map((imageId, index) => ({
      updateOne: {
        filter: { _id: collegeId, 'gallery.id': imageId },
        update: { $set: { 'gallery.$.displayOrder': index } },
      },
    }));
    if (ops.length) await this.model.bulkWrite(ops);
    return this.model.findById(collegeId).exec();
  }

  async recordAudit(entry: Partial<AuditLog>): Promise<void> {
    await this.auditModel.create({ ...entry, beforeSnapshot: entry.beforeSnapshot ?? null, afterSnapshot: entry.afterSnapshot ?? null, ipAddress: entry.ipAddress ?? null, timestamp: new Date() });
  }

  getAuditLogs(filters?: { adminId?: string; targetId?: string }) {
    return this.auditModel.find(filters ?? {}).sort({ timestamp: -1 }).exec();
  }

  getModel(): Model<CollegeDocument> {
    return this.model;
  }
}
