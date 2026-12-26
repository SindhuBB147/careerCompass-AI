import { Injectable, Logger } from '@nestjs/common';
import { CollegeRepository } from '../../colleges/repositories/college.repository';
import { CutoffService } from '../../cutoffs/cutoff.service';
import { PredictionEngineService, RankedCollegeResult } from '../../predictions/services/prediction-engine.service';
import { PredictCollegesDto } from '../../predictions/dto/predict-colleges.dto';
import { courseMatchesSelection, KCET_ENGINEERING_COURSE_OPTIONS, allowedCategoriesForExam } from '../../predictions/utils/course-matcher.util';
import { ScholarshipService } from '../../scholarships/services/scholarship.service';
import { FinancialDashboardService } from '../../financial-planning/services/financial-dashboard.service';
import { RoadmapGeneratorService } from '../../roadmap/services/roadmap-generator.service';
import { CareerCatalogService, CareerSummary } from '../../roadmap/services/career-catalog.service';
import { StructuredContextItem } from '../../../common/ai-client/ai-service.client';
import {
  CareerOptionsBlock, CollegeComparisonBlock, CollegePredictionsBlock, ComparisonCell, CostEstimateBlock, CostLine,
  CounsellorBlock, ExamOverviewBlock, FitLabel, PredictionBranchRow, PredictionCollegeRow, ProfileRequestBlock,
  ProfileUpdateBlock, RoadmapBlock, ScholarshipsBlock, collegeIdsInBlocks,
} from '../counsellor-blocks';
import {
  ALTERNATIVE_BRANCHES, BranchSlot, CounsellorIntent, MAJOR_BRANCHES, MemorySlotsLike, ProfileSlots, ResolvedSlots,
  branchByShort, detectIntent, extractSlots, formatInr, formatRank, locationMatches, requestedCount, resolveSlots,
  statedExamRanks, wantsComparisonOfPrevious,
} from './counsellor-slots.util';

export interface ToolContext {
  userId: string;
  query: string;
  /** Earlier user messages in this conversation, oldest first. */
  previousUserMessages: string[];
  /** Blocks of earlier assistant messages, oldest first. */
  previousBlocks: CounsellorBlock[][];
  profile: ProfileSlots;
  user: any;
  memory?: MemorySlotsLike;
}

export interface ToolResult {
  intent: CounsellorIntent;
  slots: ResolvedSlots;
  blocks: CounsellorBlock[];
  /** Verified data for the language model's prompt. */
  contextItems: StructuredContextItem[];
  /** A complete answer written only from the data above; used when no language model is available. */
  summary?: string;
  followUps: string[];
}

const FIT_ORDER: Record<FitLabel, number> = { target: 0, safer: 1, reach: 2, outside: 3, 'no-data': 4 };
const FIT_LABEL: Record<FitLabel, string> = { target: 'Target', safer: 'Safer', reach: 'Reach', outside: 'Outside range', 'no-data': 'No data' };
const EXAM_AUTHORITY: Record<string, string> = { KCET: 'KEA', COMEDK: 'COMEDK', NEET: 'MCC/KEA' };

/**
 * Compares a rank with one historical closing rank. A label, not a
 * probability: CareerCompass has one verified year per exam, which is not
 * enough evidence for a percentage.
 */
export function fitForRank(rank: number, closingRank: number | null | undefined): { fit: FitLabel; margin: number | null } {
  if (!closingRank || closingRank <= 0) return { fit: 'no-data', margin: null };
  const margin = closingRank - rank;
  const ratio = rank / closingRank;
  if (ratio <= 0.85) return { fit: 'safer', margin };
  if (ratio <= 1) return { fit: 'target', margin };
  if (ratio <= 1.15) return { fit: 'reach', margin };
  return { fit: 'outside', margin };
}

function careerMatchesQuery(q: string, c: CareerSummary): number {
  const name = c.name.toLowerCase();
  const idWords = c.careerId.replace(/-/g, ' ');
  if (q.includes(name) || q.includes(idWords)) return name.length + 10;
  const SYNONYMS: Record<string, RegExp> = {
    'software-engineer': /\b(software (developer|engineer)|sde|programmer|coder)\b/,
    'medical-careers': /\b(doctor|mbbs|physician|surgeon|medicine)\b/,
    'dental-careers': /\b(dentist|bds|dental)\b/,
    'full-stack-developer': /\b(web developer|full ?stack)\b/,
    'data-scientist': /\b(data scien\w*|data analyst)\b/,
    'ai-engineer': /\b(ai engineer|artificial intelligence engineer)\b/,
    'ml-engineer': /\b(ml engineer|machine learning engineer)\b/,
    'cybersecurity-engineer': /\b(cyber ?security|ethical hack\w*)\b/,
    'government-jobs': /\b(ias|upsc|kpsc|civil services|government jobs?)\b/,
    'ms-abroad': /\b(ms abroad|masters abroad|study abroad)\b/,
    mba: /\bmba\b/,
    'startup-founder': /\b(startup|founder)\b/,
    'research-scientist': /\b(research(er)?|phd|scientist)\b/,
    'embedded-systems-engineer': /\b(embedded|vlsi|iot)\b/,
    'civil-engineer': /\bcivil engineer\b/,
    'mechanical-engineer': /\bmechanical engineer\b/,
    'electronics-engineer': /\belectronics engineer\b/,
  };
  return SYNONYMS[c.careerId]?.test(q) ? 5 : 0;
}

/**
 * The AI Counsellor's deterministic "tools": for each question it works out
 * which CareerCompass module answers it, calls that module with the
 * student's facts, and returns (1) cards for the UI, (2) verified context
 * for the language model, and (3) a data-only summary for guidance mode.
 * It never estimates anything the modules don't return.
 */
@Injectable()
export class CounsellorToolsService {
  private readonly logger = new Logger('CounsellorToolsService');

  constructor(
    private readonly predictionEngine: PredictionEngineService,
    private readonly collegeRepo: CollegeRepository,
    private readonly cutoffService: CutoffService,
    private readonly scholarshipService: ScholarshipService,
    private readonly financialDashboard: FinancialDashboardService,
    private readonly roadmapGenerator: RoadmapGeneratorService,
    private readonly careerCatalog: CareerCatalogService,
  ) {}

  async run(ctx: ToolContext): Promise<ToolResult> {
    const slots = resolveSlots(ctx.query, ctx.previousUserMessages, ctx.memory, ctx.profile);
    const intent = this.detectContextualIntent(ctx);
    const result: ToolResult = { intent, slots, blocks: [], contextItems: [], followUps: [] };

    try {
      switch (intent) {
        case 'college_prediction': await this.collegePrediction(ctx, slots, result); break;
        case 'alternative_branches': await this.alternativeBranches(ctx, slots, result); break;
        case 'college_comparison': await this.collegeComparison(ctx, slots, result); break;
        case 'exam_comparison': await this.examComparison(ctx, slots, result); break;
        case 'scholarships': await this.scholarships(ctx, result); break;
        case 'cost_estimate': await this.costEstimate(ctx, slots, result); break;
        case 'roadmap': await this.roadmap(ctx, result); break;
        case 'career_options': await this.careerOptions(ctx, slots, result); break;
        default: break;
      }
    } catch (err) {
      // A failing module must not take the whole answer down; the language
      // model still answers, and says data is unavailable.
      this.logger.warn(`Counsellor tool "${intent}" failed: ${(err as Error).message}`);
      result.blocks.push({
        type: 'notice', tone: 'warning', title: 'Verified data unavailable',
        text: 'CareerCompass could not load the records for this question right now. The answer below is general guidance only.',
      });
    }

    const update = this.profileUpdate(ctx, slots);
    if (update) result.blocks.push(update);

    if (result.summary) {
      result.contextItems.unshift({
        type: 'tool_summary',
        id: `tool-${intent}`,
        title: 'CareerCompass answer from verified records',
        content: result.summary,
      });
    }
    return result;
  }

  /**
   * Intent from the current message; a short follow-up that only changes a
   * fact ("what about ECE?", "for 2A?", "round 1?", "in Mysuru") continues
   * the previous college prediction instead of being treated as small talk.
   */
  detectContextualIntent(ctx: ToolContext): CounsellorIntent {
    const stated = extractSlots(ctx.query);
    const intent = detectIntent(ctx.query, stated);
    if (intent !== 'general') return intent;
    const last = ctx.previousBlocks[ctx.previousBlocks.length - 1] ?? [];
    const continuesPrediction = last.some(b => b.type === 'college_predictions');
    const changesAFact = stated.branches.length || stated.category || stated.location || stated.cutoffRound || stated.rank || stated.exam;
    if (continuesPrediction && changesAFact && ctx.query.trim().split(/\s+/).length <= 12) return 'college_prediction';
    return intent;
  }

  // ── College prediction ──────────────────────────────────────────────────

  private missingForPrediction(slots: ResolvedSlots): ProfileRequestBlock['fields'] {
    const missing: ProfileRequestBlock['fields'] = [];
    if (!slots.exam) missing.push('exam');
    if (!slots.rank) missing.push('rank');
    return missing;
  }

  private knownSlots(slots: ResolvedSlots): Record<string, string> {
    const known: Record<string, string> = {};
    if (slots.exam) known.exam = slots.exam;
    if (slots.rank) known.rank = String(slots.rank);
    if (slots.category) known.category = slots.category;
    if (slots.branches.length) known.branches = slots.branches.map(b => b.short).join(', ');
    if (slots.location) known.location = slots.location;
    return known;
  }

  private async collegePrediction(ctx: ToolContext, slots: ResolvedSlots, result: ToolResult, opts: { alternativesFor?: string } = {}): Promise<void> {
    const missing = this.missingForPrediction(slots);
    if (missing.length) {
      const what = missing.map(f => (f === 'exam' ? 'entrance exam (KCET, COMEDK or NEET)' : 'rank')).join(' and ');
      result.blocks.push({
        type: 'profile_request',
        reason: `To compare colleges with verified cutoffs I need your ${what}.`,
        fields: missing.includes('rank') && !slots.category ? [...missing, 'category'] : missing,
        retryQuestion: ctx.query,
        known: this.knownSlots(slots),
      });
      result.summary = `To check which colleges fit you, I need your **${what}**. ` +
        'Share it here (or fill in the short form below) and I\'ll compare it with the verified cutoff records — I won\'t guess a rank.';
      return;
    }

    const exam = slots.exam!;
    const rank = slots.rank!;
    if (exam === 'NEET') {
      result.blocks.push({
        type: 'notice', tone: 'info', title: 'NEET predictions need your counselling pool',
        text: 'NEET cutoffs are only comparable within the same counselling authority and quota. Use the College Prediction page to choose them; the counsellor will not mix pools.',
      });
      result.summary = `NEET rank ${formatRank(rank)} noted. NEET cutoffs can only be compared within the same counselling authority (MCC or KEA) and quota, so choose those on the **College Prediction** page for verified results. I won't estimate a seat without them.`;
      result.followUps = ['Explain the difference between MCC and KEA counselling', 'Suggest medical career options'];
      return;
    }

    const coverage = await this.cutoffService.getVerifiedCoverage(exam);
    if (!coverage.length) {
      result.blocks.push({ type: 'notice', tone: 'warning', title: `No verified ${exam} cutoffs`, text: `CareerCompass has no verified ${exam} cutoff records yet, so college predictions are unavailable.` });
      result.summary = `CareerCompass doesn't have verified ${exam} cutoff records yet, so I can't compare your rank with colleges. I won't estimate cutoffs without them.`;
      return;
    }

    const notes: string[] = [];
    const allowed = allowedCategoriesForExam(exam) ?? [];
    let category = slots.category ?? 'GM';
    if (!slots.category) notes.push(`I used **General Merit (GM)** because your category isn't known — tell me your category for exact results.`);
    if (!allowed.some(a => a.toUpperCase() === category.toUpperCase())) {
      notes.push(`${category} isn't a ${exam} ${exam === 'COMEDK' ? 'seat type' : 'category'}, so I compared against GM.`);
      category = 'GM';
    }
    const horizontal = exam === 'KCET' ? slots.horizontalReservation : undefined;

    const years = [...new Set(coverage.map(c => c.year))].sort((a, b) => b - a);
    const preferredYear = slots.cutoffYear && years.includes(slots.cutoffYear) ? slots.cutoffYear : years[0];
    if (slots.cutoffYear && slots.cutoffYear !== preferredYear) notes.push(`There are no verified ${exam} ${slots.cutoffYear} cutoffs, so I used ${preferredYear}.`);
    const yearOrder = [preferredYear, ...years.filter(y => y !== preferredYear)];

    const branchSlots: BranchSlot[] = slots.branches.length
      ? slots.branches
      : MAJOR_BRANCHES.map(s => branchByShort(s)!).filter(Boolean);
    if (!slots.branches.length) notes.push('You didn\'t name a branch, so I included the main engineering branches.');
    const labels = [...new Set(branchSlots.map(b => (exam === 'COMEDK' ? b.comedkLabel : b.kcetLabel)))];
    const kcetLabels = branchSlots.map(b => b.kcetLabel);

    let prediction: Awaited<ReturnType<PredictionEngineService['predictColleges']>> | null = null;
    let year = preferredYear;
    let round = coverage.filter(c => c.year === preferredYear).map(c => c.round).sort((a, b) => b - a)[0];
    const requestedRound = slots.cutoffRound;

    for (const y of yearOrder) {
      const roundsForYear = coverage.filter(c => c.year === y).map(c => c.round).sort((a, b) => b - a);
      const roundOrder = requestedRound && roundsForYear.includes(requestedRound) ? [requestedRound] : roundsForYear;
      let found = false;
      for (const r of roundOrder) {
        const dto = Object.assign(new PredictCollegesDto(), {
          examCode: exam, rank, category, cutoffYear: y, cutoffRound: r,
          discipline: exam === 'KCET' ? 'Engineering' : undefined,
          courseSelections: labels,
          horizontalReservations: horizontal ? [horizontal] : undefined,
          sortBy: 'rank_fit', page: 1, limit: 300,
        } as Partial<PredictCollegesDto>);
        try {
          const candidate = await this.predictionEngine.predictColleges(dto);
          if (candidate.results.length) {
            prediction = candidate;
            year = y;
            round = r;
            found = true;
            break;
          }
        } catch (err) {
          if ((err as { code?: string }).code !== 'INSUFFICIENT_DATA' && !/No verified/i.test((err as Error).message)) throw err;
        }
      }
      if (found) break;
    }
    if (year !== preferredYear) {
      notes.push(`No verified ${exam} ${preferredYear} engineering cutoffs matched ${branchSlots.map(b => b.short).join(', ')}, so I used ${year} Round ${round}.`);
    }

    const scope = `${exam} ${year} Round ${round}, ${category}${horizontal ? ` (${horizontal})` : ''}`;
    if (!prediction || !prediction.results.length) {
      result.blocks.push({ type: 'notice', tone: 'info', title: 'No matching verified cutoffs', text: `No verified ${scope} cutoff rows match ${branchSlots.map(b => b.short).join(', ')}.` });
      result.summary = `I couldn't find verified **${scope}** closing ranks for ${branchSlots.map(b => b.short).join(', ')}. Try another branch or category — I won't estimate a cutoff that isn't in the records.`;
      return;
    }

    let colleges = prediction.results;
    if (slots.location) {
      const local = colleges.filter(c => locationMatches(slots.location!, c.city, c.district, c.address));
      if (local.length) colleges = local;
      else notes.push(`No ${slots.location} college matched, so the list covers all of Karnataka.`);
    }

    const rows = this.rankPredictionRows(colleges, rank, exam === 'COMEDK' ? kcetLabels : undefined, /\bsafe/i.test(ctx.query));
    const inRange = rows.filter(r => r.bestFit === 'safer' || r.bestFit === 'target');
    const onlyLabels = exam === 'COMEDK' ? kcetLabels : undefined;
    const totalMatches = colleges.filter(c => this.branchRows(c, rank, onlyLabels).some(b => b.fit === 'safer' || b.fit === 'target')).length;
    const yearsAvailable = years.length;
    const probabilityNote = yearsAvailable < 2
      ? `Admission probability isn't shown: CareerCompass has verified ${exam} cutoffs for ${year} only, and one year isn't enough evidence for a percentage. Labels compare your rank with ${year} Round ${round} closing ranks.`
      : `Labels compare your rank with ${year} Round ${round} closing ranks. They are historical comparisons, not guaranteed admission.`;

    const block: CollegePredictionsBlock = {
      type: 'college_predictions', exam, rank, category, horizontalReservation: horizontal, year, round,
      branches: branchSlots.map(b => b.short), location: slots.location, totalMatches,
      rows: rows.slice(0, 10), probabilityNote,
      source: `${EXAM_AUTHORITY[exam]} ${exam} ${year} Round ${round} closing ranks (verified records)`,
    };
    result.blocks.push(block);

    const top = block.rows.slice(0, 3);
    const branchText = block.branches.join(', ');
    const heading = opts.alternativesFor
      ? `## Alternatives to ${opts.alternativesFor} for ${exam} rank ${formatRank(rank)}`
      : `## Colleges for ${exam} rank ${formatRank(rank)} · ${category}${slots.branches.length ? ` · ${branchText}` : ''}`;
    const lines = [
      heading,
      `I compared your rank with verified **${scope}** closing ranks${slots.location && !notes.some(n => n.startsWith('No ' + slots.location)) ? ` in ${slots.location}` : ''}. ` +
        (totalMatches
          ? `**${totalMatches} college${totalMatches === 1 ? '' : 's'}** had a closing rank at or beyond ${formatRank(rank)} for ${branchText}.`
          : `None had a closing rank at or beyond ${formatRank(rank)} for ${branchText}; the nearest stretch options are listed.`),
      '',
      ...top.map(r => {
        const b = r.branches[0];
        return `- **${r.collegeName}** (${r.city}) — ${b.courseName}: closing rank ${b.closingRank ? formatRank(b.closingRank) : 'n/a'} · ${FIT_LABEL[b.fit]}`;
      }),
      '',
      '*Target* = your rank is within 15% of the closing rank, *Safer* = comfortably inside it, *Reach* = up to 15% beyond it.',
      probabilityNote,
      ...notes.map(n => `> ${n}`),
    ];
    result.summary = lines.join('\n');
    result.contextItems.push({
      type: 'tool_result', id: `predictions-${exam}-${rank}`,
      title: `Verified ${scope} closing ranks compared with rank ${rank}`,
      content: `${block.rows.map(r => `${r.collegeName} (${r.city}, ${r.collegeType}${r.nirfRank ? `, NIRF ${r.nirfRank}` : ''}): ` +
        r.branches.map(b => `${b.courseName} closing ${b.closingRank ?? 'n/a'} → ${FIT_LABEL[b.fit]}`).join('; ')).join(' | ')}. ` +
        `${totalMatches} colleges in range. ${probabilityNote} (Shown to the student as a table below the answer.)`,
    });

    const topName = inRange[0]?.collegeName ?? block.rows[0]?.collegeName;
    result.followUps = [
      block.rows.length >= 2 ? `Compare the top ${Math.min(3, block.rows.length)} colleges` : '',
      topName ? `Estimate the total cost at ${topName}` : '',
      slots.branches[0] ? `Suggest alternatives if I can't get ${slots.branches[0].short}` : 'Which branch suits my interests?',
      'Which scholarships am I eligible for?',
    ].filter(Boolean);
  }

  private branchRows(college: RankedCollegeResult, rank: number, onlyLabels?: string[]): PredictionBranchRow[] {
    const branches = college.branches?.length ? college.branches : [{
      courseName: college.courseName, previousYearCutoff: college.previousYearCutoff, openingRank: null,
    } as NonNullable<RankedCollegeResult['branches']>[number]];
    return branches
      .filter(b => !onlyLabels || courseMatchesSelection({ name: b.courseName, degreeType: '' }, onlyLabels, KCET_ENGINEERING_COURSE_OPTIONS))
      .map(b => {
        const { fit, margin } = fitForRank(rank, b.previousYearCutoff);
        return { courseName: b.courseName, closingRank: b.previousYearCutoff ?? null, openingRank: b.openingRank ?? null, margin, fit };
      });
  }

  /** Target first (most competitive you still fit), then safer, then a couple of reach options. */
  rankPredictionRows(colleges: RankedCollegeResult[], rank: number, onlyLabels?: string[], preferSafe = false): PredictionCollegeRow[] {
    const rows: PredictionCollegeRow[] = [];
    for (const c of colleges) {
      const branches = this.branchRows(c, rank, onlyLabels).filter(b => b.fit !== 'no-data' && b.fit !== 'outside')
        .sort((a, b) => FIT_ORDER[a.fit] - FIT_ORDER[b.fit] || (a.closingRank ?? 0) - (b.closingRank ?? 0));
      if (!branches.length) continue;
      rows.push({
        collegeId: c.collegeId, collegeName: c.collegeName, city: c.city || c.district || '', collegeType: c.collegeType,
        nirfRank: c.nirfRank ?? null, feePerYear: c.feePerYear ?? null, placementAverage: c.placementAverage ?? null,
        bestFit: branches[0].fit, branches: branches.slice(0, 3),
      });
    }
    const minClosing = (r: PredictionCollegeRow) => Math.min(...r.branches.filter(b => b.fit === r.bestFit).map(b => b.closingRank ?? Infinity));
    const by = (fit: FitLabel) => rows.filter(r => r.bestFit === fit).sort((a, b) => minClosing(a) - minClosing(b));
    const target = by('target');
    const safer = by('safer');
    const reach = by('reach').sort((a, b) => minClosing(b) - minClosing(a)); // closest to your rank first
    return preferSafe
      ? [...safer.slice(0, 7), ...target.slice(0, 3)]
      : [...target.slice(0, 5), ...safer.slice(0, 4), ...reach.slice(0, 2)];
  }

  private async alternativeBranches(ctx: ToolContext, slots: ResolvedSlots, result: ToolResult): Promise<void> {
    const base = slots.sources.branches === 'message' || slots.branches.length ? slots.branches[0] : branchByShort('CSE')!;
    const baseShort = base?.short ?? 'CSE';
    const alternatives = (ALTERNATIVE_BRANCHES[baseShort] ?? ALTERNATIVE_BRANCHES.CSE).map(s => branchByShort(s)!).filter(Boolean);
    if (!slots.rank || !slots.exam) {
      result.blocks.push({
        type: 'profile_request',
        reason: `I can check which of these alternatives to ${baseShort} fit your rank once I know your exam and rank.`,
        fields: this.missingForPrediction(slots), retryQuestion: ctx.query, known: this.knownSlots(slots),
      });
      result.summary = `## Alternatives to ${baseShort}\nBranches with closely related coursework: ${alternatives.map(a => `**${a.short}**`).join(', ')}. ` +
        'Share your exam and rank and I\'ll check which of them had verified closing ranks that fit you.';
      result.followUps = [`What is the difference between ${baseShort} and ${alternatives[0]?.short ?? 'ISE'}?`, 'Suggest career options for these branches'];
      return;
    }
    await this.collegePrediction(ctx, { ...slots, branches: alternatives }, result, { alternativesFor: baseShort });
  }

  // ── College comparison ──────────────────────────────────────────────────

  private async collegeComparison(ctx: ToolContext, slots: ResolvedSlots, result: ToolResult): Promise<void> {
    const mentioned = await this.collegeRepo.findMentionedInText(ctx.query, 4);
    let ids = mentioned.map(c => String(c._id));
    if (ids.length < 2 || wantsComparisonOfPrevious(ctx.query)) {
      const previous = [...ctx.previousBlocks].reverse().map(collegeIdsInBlocks).find(list => list.length >= 2) ?? [];
      const wanted = requestedCount(ctx.query, 3);
      ids = [...new Set([...ids, ...previous])].slice(0, Math.max(wanted, ids.length));
    }
    if (ids.length < 2) {
      result.blocks.push({
        type: 'profile_request', reason: 'Tell me which colleges to compare — two to four names or short forms (e.g. RVCE, BMSCE, PESU).',
        fields: ['college'], retryQuestion: ctx.query, known: this.knownSlots(slots),
      });
      result.summary = 'Which colleges should I compare? Name two to four (short forms like **RVCE**, **BMSCE** or **PESU** work), and I\'ll compare fees, placements, NIRF rank and your cutoff fit from verified records.';
      return;
    }

    const docs = await this.collegeRepo.findByIds(ids);
    const byId = new Map(docs.map((d: any) => [String(d._id), d]));
    const colleges = ids.map(id => byId.get(id)).filter(Boolean).slice(0, 4) as any[];
    if (colleges.length < 2) {
      result.summary = 'I could only find one of those colleges in CareerCompass. Check the names and try again.';
      return;
    }

    const branch = slots.branches[0];
    const pickCourse = (c: any) => (branch
      ? (c.courses ?? []).find((course: any) => courseMatchesSelection({ name: course.name, degreeType: course.degreeType ?? '' }, [branch.kcetLabel], KCET_ENGINEERING_COURSE_OPTIONS))
      : undefined);
    const latestPlacement = (c: any) => [...(c.placementSummary ?? [])].sort((a: any, b: any) => b.year - a.year)[0];
    const cell = (value: string | null | undefined, verified = true): ComparisonCell =>
      (value ? { value, verified } : { value: 'Not on file', verified: false });

    // Your closing-rank fit, when exam + category are known.
    const exam = slots.exam && slots.exam !== 'NEET' ? slots.exam : undefined;
    const cutoffCells: ComparisonCell[] = [];
    const fitCells: ComparisonCell[] = [];
    if (exam) {
      const coverage = await this.cutoffService.getVerifiedCoverage(exam);
      const latest = coverage[0];
      const allowed = allowedCategoriesForExam(exam) ?? [];
      const category = slots.category && allowed.includes(slots.category) ? slots.category : 'GM';
      const code = exam === 'KCET' ? this.kcetCutoffCode(category, slots.horizontalReservation) : category;
      for (const c of colleges) {
        if (!latest) { cutoffCells.push(cell(null)); fitCells.push(cell(null)); continue; }
        const rows: any[] = await this.cutoffService.findCollegeCutoffsForContext(String(c._id), {
          examCode: exam, category: code, coursePattern: branch ? new RegExp(this.branchPattern(branch), 'i') : undefined, limit: 40,
        });
        const latestRound = Math.max(...rows.filter(r => r.year === latest.year).map(r => r.round));
        const sameList = rows.filter(r => r.year === latest.year && r.round === latestRound).sort((a, b) => a.closingRank - b.closingRank);
        // Named branch: its row. Otherwise, with a rank, the most competitive
        // branch the rank still fits (else the nearest one); without a rank,
        // the most competitive branch.
        const best = branch || !slots.rank
          ? sameList[0]
          : sameList.find(r => r.closingRank >= slots.rank!) ?? sameList[sameList.length - 1];
        cutoffCells.push(best ? cell(`${formatRank(best.closingRank)} (${best.courseName ?? 'branch'}, ${best.year} R${best.round})`) : cell(null));
        fitCells.push(best && slots.rank ? cell(FIT_LABEL[fitForRank(slots.rank, best.closingRank).fit]) : cell(slots.rank ? null : 'Add your rank', !!slots.rank));
      }
    }

    const rows: CollegeComparisonBlock['rows'] = [
      { label: 'Location', cells: colleges.map(c => cell([c.city, c.district && c.district !== c.city ? c.district : null].filter(Boolean).join(', '))) },
      { label: 'College type', cells: colleges.map(c => cell(c.collegeType)) },
      { label: 'NIRF rank', cells: colleges.map(c => cell(c.accreditation?.nirfRank ? `#${c.accreditation.nirfRank}` : null)) },
      { label: 'NAAC grade', cells: colleges.map(c => cell(c.accreditation?.naac)) },
      {
        label: branch ? `${branch.short} fee / year` : 'Tuition fee / year',
        cells: colleges.map(c => {
          const fee = pickCourse(c)?.feePerYear ?? c.feeBreakdown?.tuitionFee ?? c.feeBreakdown?.totalAnnualFee;
          return cell(fee ? formatInr(fee) : null);
        }),
      },
      {
        label: 'Hostel fee / year',
        cells: colleges.map(c => {
          const fee = c.hostelInfo?.hostelFeePerYear ?? c.feeBreakdown?.hostelFee;
          const available = c.hostelInfo?.boysHostel || c.hostelInfo?.girlsHostel;
          return cell(fee ? formatInr(fee) : available ? 'Hostel available, fee not on file' : null, !!fee);
        }),
      },
      {
        label: 'Placements (latest)',
        cells: colleges.map(c => {
          const p = latestPlacement(c);
          if (!p) return cell(null);
          const parts = [
            p.placementPercentage != null ? `${p.placementPercentage}% placed` : null,
            p.averagePackage != null ? `avg ₹${p.averagePackage} LPA` : null,
            p.medianPackage != null ? `median ₹${p.medianPackage} LPA` : null,
            p.highestPackage != null ? `highest ₹${p.highestPackage} LPA` : null,
          ].filter(Boolean);
          return cell(parts.length ? `${parts.join(' · ')} (${p.year})` : null);
        }),
      },
      { label: 'Top recruiters', cells: colleges.map(c => cell((latestPlacement(c)?.topRecruiters ?? []).slice(0, 4).join(', ') || null)) },
      {
        label: 'Branches offered',
        cells: colleges.map(c => {
          const n = (c.courses ?? []).length;
          const has = branch ? pickCourse(c) : null;
          return cell(n ? `${n} courses${branch ? ` · ${has ? `offers ${branch.short}` : `no ${branch.short} on file`}` : ''}` : null);
        }),
      },
      {
        label: 'Facilities',
        cells: colleges.map(c => cell([...(c.campus?.facilities ?? []), ...(c.hostelInfo?.amenities ?? [])].slice(0, 5).join(', ') || null)),
      },
    ];
    if (exam) {
      rows.push({ label: `${exam} closing rank${branch ? ` (${branch.short})` : slots.rank ? ' (best-fit branch)' : ' (most competitive branch)'}`, cells: cutoffCells });
      rows.push({ label: slots.rank ? `Fit for rank ${formatRank(slots.rank)}` : 'Your fit', cells: fitCells });
    }

    const highlights = this.comparisonHighlights(colleges, pickCourse, latestPlacement);
    const block: CollegeComparisonBlock = {
      type: 'college_comparison',
      colleges: colleges.map(c => ({ collegeId: String(c._id), collegeName: c.name, slug: c.slug })),
      rows, highlights,
      source: 'CareerCompass college records (fees, placements and NIRF as reported by each college; cutoffs from verified counselling lists)',
    };
    result.blocks.push(block);

    const names = colleges.map(c => c.name);
    result.summary = [
      `## ${names.join(' vs ')}`,
      'Here is how they compare on the verified data CareerCompass holds. Fields marked *Not on file* are missing from the records — I haven\'t filled them in.',
      '',
      ...highlights.map(h => `- ${h}`),
      '',
      'Weigh fit for your rank first, then total cost and placement outcomes for your branch. Placement figures are past results, not a promise of future packages.',
    ].join('\n');
    result.contextItems.push({
      type: 'tool_result', id: `comparison-${block.colleges.map(c => c.collegeId).join('-')}`,
      title: `Verified comparison: ${names.join(', ')}`,
      content: rows.map(r => `${r.label}: ${r.cells.map((c, i) => `${names[i]} = ${c.value}`).join('; ')}`).join(' | ') + ' (Shown to the student as a table below the answer.)',
    });
    result.followUps = [
      `Estimate the total cost at ${names[0]}`,
      slots.rank ? `What are my chances at ${names[1]}?` : 'Check my admission chances',
      'Which scholarships am I eligible for?',
    ];
  }

  private comparisonHighlights(colleges: any[], pickCourse: (c: any) => any, latestPlacement: (c: any) => any): string[] {
    const out: string[] = [];
    const fees = colleges.map(c => ({ c, fee: pickCourse(c)?.feePerYear ?? c.feeBreakdown?.tuitionFee ?? c.feeBreakdown?.totalAnnualFee }))
      .filter(x => x.fee > 0).sort((a, b) => a.fee - b.fee);
    if (fees.length >= 2) out.push(`**Lowest fee:** ${fees[0].c.name} (${formatInr(fees[0].fee)}/year vs ${formatInr(fees[fees.length - 1].fee)} at ${fees[fees.length - 1].c.name}).`);
    const nirf = colleges.filter(c => c.accreditation?.nirfRank).sort((a, b) => a.accreditation.nirfRank - b.accreditation.nirfRank);
    if (nirf.length) out.push(`**Best NIRF rank on file:** ${nirf[0].name} (#${nirf[0].accreditation.nirfRank})${nirf.length < colleges.length ? '; others have no NIRF rank on file' : ''}.`);
    const placed = colleges.map(c => ({ c, p: latestPlacement(c) })).filter(x => x.p?.averagePackage != null)
      .sort((a, b) => b.p.averagePackage - a.p.averagePackage);
    if (placed.length) out.push(`**Highest average package on file:** ${placed[0].c.name} (₹${placed[0].p.averagePackage} LPA, ${placed[0].p.year}).`);
    if (!out.length) out.push('CareerCompass has too little fee, ranking or placement data on these colleges to draw a verified comparison.');
    return out;
  }

  private kcetCutoffCode(category: string, horizontal?: string): string {
    const base: Record<string, string> = { GM: 'GM', SC: 'SCG', ST: 'STG', 'Cat-1': '1G', '2A': '2AG', '2B': '2BG', '3A': '3AG', '3B': '3BG' };
    const code = base[category] ?? 'GM';
    if (!horizontal) return code;
    const suffix = horizontal === 'Rural Quota' ? 'R' : 'K';
    return code === 'GM' ? `GM${suffix}` : `${code.slice(0, -1)}${suffix}`;
  }

  private branchPattern(branch: BranchSlot): string {
    const option = KCET_ENGINEERING_COURSE_OPTIONS.find(o => o.label === branch.kcetLabel);
    return (option?.keywords ?? [branch.short]).map(k => k.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s*&\s*/g, '\\s*(&|and)\\s*')).join('|');
  }

  // ── KCET vs COMEDK ──────────────────────────────────────────────────────

  private async examComparison(ctx: ToolContext, slots: ResolvedSlots, result: ToolResult): Promise<void> {
    const exams: Array<'KCET' | 'COMEDK'> = ['KCET', 'COMEDK'];
    // Ranks only for the exam they belong to: saved exam profiles, then
    // ranks the student stated together with an exam in this conversation.
    const profileRanks: Record<string, number | undefined> = {};
    for (const ep of ctx.user?.examProfiles ?? []) if (ep.rank > 0) profileRanks[ep.examCode] = ep.rank;
    for (const { exam, rank } of statedExamRanks([...ctx.previousUserMessages, ctx.query])) profileRanks[exam] = rank;

    const rows: ExamOverviewBlock['rows'] = [];
    for (const exam of exams) {
      const coverage = await this.cutoffService.getVerifiedCoverage(exam);
      const years = [...new Set(coverage.map(c => c.year))];
      const latestYear = years[0];
      const latest = coverage.filter(c => c.year === latestYear);
      const row: ExamOverviewBlock['rows'][number] = {
        exam,
        years: years.join(', ') || 'None verified',
        rounds: latest.map(c => `R${c.round}`).sort().join(', ') || '—',
        records: coverage.reduce((n, c) => n + c.records, 0),
        colleges: Math.max(0, ...latest.map(c => c.colleges)),
        categories: (allowedCategoriesForExam(exam) ?? []).join(', '),
      };
      const rank = profileRanks[exam];
      if (rank && latest.length) {
        row.studentRank = rank;
        try {
          const branchSlots = slots.branches.length ? slots.branches : [branchByShort('CSE')!];
          const prediction = await this.predictionEngine.predictColleges(Object.assign(new PredictCollegesDto(), {
            examCode: exam, rank, category: exam === 'COMEDK' ? (slots.category === 'KKR' ? 'KKR' : 'GM') : (slots.category && slots.category !== 'KKR' ? slots.category : 'GM'),
            cutoffYear: latestYear, cutoffRound: latest[0].round, discipline: exam === 'KCET' ? 'Engineering' : undefined,
            courseSelections: branchSlots.map(b => (exam === 'COMEDK' ? b.comedkLabel : b.kcetLabel)),
            sortBy: 'rank_fit', page: 1, limit: 300,
          } as Partial<PredictCollegesDto>));
          row.inRange = prediction.results.filter(c => this.branchRows(c, rank).some(b => b.fit === 'safer' || b.fit === 'target')).length;
        } catch {
          // Leave inRange unset: the row still shows coverage.
        }
      }
      rows.push(row);
    }
    result.blocks.push({ type: 'exam_overview', rows, source: 'Verified KCET (KEA) and COMEDK cutoff records in CareerCompass' });
    result.summary = [
      '## KCET vs COMEDK',
      '**KCET** is Karnataka\'s state entrance run by KEA; seats are allotted by reservation category (GM, 2A, 3B, SC, ST…) and Karnataka domicile rules apply. ' +
        '**COMEDK UGET** fills seats in participating private colleges and uses seat types (GM, KKR) instead of KCET categories. Ranks from one exam can\'t be compared with the other\'s cutoffs.',
      '',
      ...rows.map(r => `- **${r.exam}:** verified cutoffs for ${r.years} (${r.rounds}), ${r.colleges} colleges in the latest list` +
        (r.studentRank ? `; with rank ${formatRank(r.studentRank)}, **${r.inRange ?? 'n/a'}** colleges had a closing rank at or beyond yours${slots.branches.length ? ` for ${slots.branches.map(b => b.short).join(', ')}` : ' for CSE'}` : '') + '.'),
      '',
      'Many students apply through both and compare offers round by round. Check each exam\'s current official bulletin for eligibility, fees and dates.',
    ].join('\n');
    result.followUps = [
      profileRanks.KCET ? 'Show colleges for my KCET rank' : 'I got a KCET rank — suggest colleges',
      profileRanks.COMEDK ? 'Show colleges for my COMEDK rank' : 'I got a COMEDK rank — suggest colleges',
      'Explain GM vs KKR seat types',
    ];
  }

  // ── Scholarships ────────────────────────────────────────────────────────

  private async scholarships(ctx: ToolContext, result: ToolResult): Promise<void> {
    const user = ctx.user;
    const recs = await this.scholarshipService.getRecommended(ctx.userId, 6).catch(() => []);
    const now = Date.now();
    const items: ScholarshipsBlock['items'] = recs.map(r => {
      const s: any = r.scholarship;
      const deadline = s.applicationDeadline ? new Date(s.applicationDeadline) : null;
      return {
        id: String(s._id ?? s.id), slug: s.slug, name: s.name,
        provider: s.providerName ?? s.provider,
        award: s.awardAmount?.displayText ?? (s.awardAmount?.type === 'percentage' ? `${s.awardAmount.value}% fee waiver` : s.awardAmount?.value ? formatInr(s.awardAmount.value) : 'See official notice'),
        deadline: deadline ? deadline.toISOString() : null,
        daysLeft: deadline ? Math.ceil((deadline.getTime() - now) / 86_400_000) : null,
        // The eligibility engine's verdict, not the ranking tier: a scheme
        // whose category or income can't be checked yet is "Needs details".
        verdict: r.eligibility.verdict === 'eligible' ? 'Eligible' : r.eligibility.verdict === 'not_eligible' ? 'Not eligible' : 'Needs details',
        passed: r.eligibility.reasons.passed.slice(0, 4),
        failed: r.eligibility.reasons.failed.slice(0, 3),
        unknown: r.eligibility.reasons.unknown.slice(0, 3),
        incomeLimit: s.eligibility?.maxIncome ?? null,
        categories: s.eligibility?.categories ?? [],
        documents: (s.documents ?? []).slice(0, 6),
        applyUrl: s.links?.applyLink ?? s.links?.officialWebsite ?? null,
      };
    });
    const missingProfile: string[] = [];
    if (!user?.familyIncomeAnnual) missingProfile.push('family income');
    if (!user?.category && !user?.categoryReservation?.reservationCategory) missingProfile.push('category');
    if (!user?.domicileState) missingProfile.push('home state');

    result.blocks.push({ type: 'scholarships', items, missingProfile, source: 'CareerCompass Scholarships module (official scheme notices)' });
    if (!items.length) {
      result.summary = 'I couldn\'t find an open scholarship in CareerCompass that matches your profile right now.' +
        (missingProfile.length ? ` Adding your ${missingProfile.join(', ')} lets me check income- and category-based schemes.` : '') +
        ' I won\'t list schemes or deadlines that aren\'t in the verified records.';
      return;
    }
    result.summary = [
      '## Scholarships that match your profile',
      `I checked open scholarships in CareerCompass against your profile. **${items.length}** look relevant:`,
      '',
      ...items.slice(0, 5).map(i => `- **${i.name}** (${i.provider}) — ${i.award}; deadline ${i.deadline ? new Date(i.deadline).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'see notice'} · ${i.verdict}`),
      '',
      missingProfile.length ? `> Add your ${missingProfile.join(', ')} to your profile so I can confirm income- and category-based eligibility.` : '',
      'Always confirm eligibility and dates on the official portal before applying.',
    ].filter(Boolean).join('\n');
    result.contextItems.push({
      type: 'tool_result', id: 'scholarships-matched', title: 'Matched scholarships (verified records)',
      content: items.map(i => `${i.name} (${i.provider}): ${i.award}; deadline ${i.deadline?.slice(0, 10) ?? 'n/a'}; ${i.verdict}; income limit ${i.incomeLimit ? formatInr(i.incomeLimit) : 'none on file'}; documents: ${i.documents.join(', ') || 'see notice'}`).join(' | ') +
        ' (Shown to the student as cards below the answer.)',
    });
    result.followUps = ['What documents do I need for these scholarships?', 'Estimate my education cost after scholarships', 'How do I apply for an education loan?'];
  }

  // ── Costs ───────────────────────────────────────────────────────────────

  private async costEstimate(ctx: ToolContext, slots: ResolvedSlots, result: ToolResult): Promise<void> {
    const mentioned = await this.collegeRepo.findMentionedInText(ctx.query, 1);
    let college: any = mentioned[0];
    if (!college) {
      const previous = [...ctx.previousBlocks].reverse().map(collegeIdsInBlocks).find(list => list.length) ?? [];
      const preferred = ctx.user?.preferences?.preferredColleges?.[0];
      const id = previous[0] ?? preferred;
      if (id) college = (await this.collegeRepo.findByIds([id]))[0];
    }
    if (!college) {
      result.blocks.push({
        type: 'profile_request', reason: 'Which college should I estimate costs for?', fields: ['college'],
        retryQuestion: ctx.query, known: this.knownSlots(slots),
      });
      result.summary = 'Which college should I estimate the cost for? Name it (e.g. **RVCE** or **BMS College of Engineering**) and I\'ll total tuition, hostel and other fees from its records, and mark what is estimated.';
      return;
    }

    const courses: any[] = college.courses ?? [];
    const branch = slots.branches[0];
    const course = (branch && courses.find(c => courseMatchesSelection({ name: c.name, degreeType: c.degreeType ?? '' }, [branch.kcetLabel], KCET_ENGINEERING_COURSE_OPTIONS)))
      ?? courses.find(c => c.feePerYear) ?? courses[0];
    if (!course) {
      result.summary = `${college.name} has no course records in CareerCompass yet, so I can't estimate its fees.`;
      return;
    }
    // A "need hostel" in chat wins; otherwise the saved preference (false is a real answer).
    const hostelRequired = slots.hostelRequired ?? ctx.profile.hostelRequired ?? ctx.user?.preferences?.hostelRequired ?? true;
    const dashboard = await this.financialDashboard.getDashboard(ctx.userId, {
      collegeId: String(college._id), courseId: course.courseId, hostelRequired,
    });
    const firstYear: CostLine[] = (dashboard.feeBreakdown.yearly[0]?.lineItems ?? [])
      .filter(li => li.amount > 0)
      .map(li => ({ label: li.label, amount: li.amount, source: li.source === 'db' ? 'verified' : 'estimated' }));
    const annual = dashboard.feeBreakdown.yearly[0]?.total ?? 0;
    const budgetMax = slots.budgetMax;
    const block: CostEstimateBlock = {
      type: 'cost_estimate', collegeId: String(college._id), collegeName: college.name, courseName: course.name,
      durationYears: dashboard.feeBreakdown.durationYears, hostelIncluded: hostelRequired, firstYear,
      totalProgramCost: dashboard.feeBreakdown.totalProgramCost,
      scholarshipSavings: dashboard.scholarshipSavings.totalEstimatedSavings,
      netCost: dashboard.netFinancialBurden, loanAmountNeeded: dashboard.loanAmountNeeded, estimatedEmi: dashboard.estimatedEmi,
      budgetMax, withinBudget: budgetMax ? annual <= budgetMax : undefined,
      source: 'CareerCompass Financial Planner (college-reported fees; sub-items marked estimated are derived from the reported total)',
    };
    result.blocks.push(block);
    const verifiedShare = firstYear.filter(l => l.source === 'verified').reduce((n, l) => n + l.amount, 0);
    result.summary = [
      `## Estimated cost: ${course.name} at ${college.name}`,
      `- **First year:** ${formatInr(annual)} ` + (verifiedShare > 0
        ? `(${formatInr(verifiedShare)} is fees the college reported; the rest is estimated)`
        : '(line items are split from the college\'s reported annual fee, so each item is an estimate)'),
      `- **Full program (${block.durationYears} years${hostelRequired ? ', with hostel' : ', without hostel'}):** ${formatInr(block.totalProgramCost)}`,
      block.scholarshipSavings > 0 ? `- **Possible scholarship savings:** ${formatInr(block.scholarshipSavings)} (if you qualify)` : '',
      `- **Net cost after scholarships:** ${formatInr(block.netCost)}`,
      block.loanAmountNeeded > 0 ? `- **Loan you may need:** ${formatInr(block.loanAmountNeeded)}${block.estimatedEmi ? ` (EMI ≈ ${formatInr(block.estimatedEmi)}/month)` : ''}` : '',
      budgetMax ? `\n${block.withinBudget ? '✅' : '⚠️'} Your budget of ${formatInr(budgetMax)}/year ${block.withinBudget ? 'covers' : 'is below'} the first-year cost of ${formatInr(annual)}.` : '',
      '',
      'Fees change every year — confirm the current fee notice with the college before paying.',
    ].filter(Boolean).join('\n');
    result.contextItems.push({
      type: 'tool_result', id: `cost-${block.collegeId}`, title: `Cost estimate: ${course.name} at ${college.name}`,
      content: `First-year lines: ${firstYear.map(l => `${l.label} ${formatInr(l.amount)} (${l.source})`).join('; ')}. Program total ${formatInr(block.totalProgramCost)}; scholarship savings ${formatInr(block.scholarshipSavings)}; net ${formatInr(block.netCost)}; loan ${formatInr(block.loanAmountNeeded)}. (Shown to the student as a table below the answer.)`,
    });
    result.followUps = ['Which scholarships can reduce this cost?', `Compare ${college.name} with another college`, 'How do education loans work?'];
  }

  // ── Roadmap ─────────────────────────────────────────────────────────────

  private async resolveCareer(query: string, userId: string): Promise<{ careerId: string | null; catalog: CareerSummary[] }> {
    const catalog = await this.careerCatalog.listSummaries();
    const q = query.toLowerCase();
    const scored = catalog.map(c => ({ c, score: careerMatchesQuery(q, c) })).filter(x => x.score > 0).sort((a, b) => b.score - a.score);
    if (scored.length) return { careerId: scored[0].c.careerId, catalog };
    return { careerId: await this.roadmapGenerator.resolveDefaultCareerId(userId), catalog };
  }

  private async roadmap(ctx: ToolContext, result: ToolResult): Promise<void> {
    const { careerId, catalog } = await this.resolveCareer(ctx.query, ctx.userId);
    if (!careerId) {
      const popular = catalog.filter(c => ['software-engineer', 'data-scientist', 'ai-engineer', 'electronics-engineer', 'mechanical-engineer', 'medical-careers'].includes(c.careerId));
      result.blocks.push({
        type: 'career_options', basis: 'Pick a career and I\'ll build its roadmap',
        careers: popular.map(c => ({ careerId: c.careerId, name: c.name, category: c.category, description: c.description, tags: c.tags.slice(0, 4) })),
      });
      result.summary = 'Which career should the roadmap aim for? Pick one below or name your own goal (for example *"roadmap to become a data scientist"*).';
      result.followUps = popular.slice(0, 3).map(c => `Build a career roadmap for ${c.name}`);
      return;
    }
    const roadmap: any = await this.roadmapGenerator.getOrGenerate(ctx.userId, careerId);
    if (!roadmap) {
      result.summary = 'I couldn\'t generate that roadmap right now. Open the Roadmap page to try again.';
      return;
    }
    const phases = [...(roadmap.phases ?? [])].sort((a: any, b: any) => a.order - b.order);
    const block: RoadmapBlock = {
      type: 'roadmap', careerId, careerName: roadmap.careerName,
      completionPercent: roadmap.analytics?.completionPercent ?? 0,
      totalMilestones: phases.reduce((n: number, p: any) => n + p.milestones.length, 0),
      phases: phases.map((p: any) => ({
        label: p.label,
        moreCount: Math.max(0, p.milestones.length - 4),
        milestones: p.milestones.slice(0, 4).map((m: any) => ({
          title: m.title, category: m.category, estimatedWeeks: m.estimatedWeeks, status: m.status,
          skills: (m.skills ?? []).slice(0, 4),
          certifications: (m.certifications ?? []).slice(0, 2).map((c: any) => `${c.name}${c.provider ? ` (${c.provider})` : ''}`),
          projects: (m.projects ?? []).slice(0, 2).map((pr: any) => pr.title),
        })),
      })),
      saved: true,
    };
    result.blocks.push(block);
    const weeks = phases.reduce((n: number, p: any) => n + p.milestones.reduce((w: number, m: any) => w + (m.estimatedWeeks ?? 0), 0), 0);
    result.summary = [
      `## Roadmap: ${roadmap.careerName}`,
      `Your roadmap has **${block.totalMilestones} milestones** across ${phases.length} stages (about ${weeks} weeks of focused work in total), from before admission to placements. It's saved to your **Roadmap** page, where you can track progress.`,
      '',
      ...block.phases.slice(0, 6).map(p => `- **${p.label}:** ${p.milestones.slice(0, 3).map(m => m.title).join(' · ')}${p.moreCount ? ` (+${p.moreCount} more)` : ''}`),
      '',
      'Timelines are suggestions — adjust them to your semester workload.',
    ].join('\n');
    result.contextItems.push({
      type: 'tool_result', id: `roadmap-${careerId}`, title: `Saved roadmap for ${roadmap.careerName}`,
      content: block.phases.map(p => `${p.label}: ${p.milestones.map(m => `${m.title} [${m.category}, ${m.estimatedWeeks}w; skills ${m.skills.join(', ')}]`).join('; ')}`).join(' | ') + ' (Shown to the student as a timeline below the answer.)',
    });
    result.followUps = ['Which certifications should I prioritise first?', 'Suggest beginner projects for this roadmap', 'What internships should I target?'];
  }

  // ── Career options ──────────────────────────────────────────────────────

  private async careerOptions(ctx: ToolContext, slots: ResolvedSlots, result: ToolResult): Promise<void> {
    const catalog = await this.careerCatalog.listSummaries();
    const interests: string[] = [...(ctx.user?.aiPersonalization?.interestAreas ?? []), ctx.user?.aiPersonalization?.careerGoal].filter(Boolean);
    const q = `${ctx.query} ${interests.join(' ')}`.toLowerCase();
    const branch = slots.branches[0]?.short;
    const categoryFor: Record<string, string[]> = {
      CSE: ['engineering_tech'], ISE: ['engineering_tech'], 'AI & ML': ['engineering_tech'], 'AI & DS': ['engineering_tech'],
      'CSE (Data Science)': ['engineering_tech'], ECE: ['engineering_tech', 'core_engineering'], EEE: ['core_engineering'],
      Mechanical: ['core_engineering'], Civil: ['core_engineering'], Biotechnology: ['sciences_research'],
    };
    const preferredCategories = slots.exam === 'NEET' || /\b(medical|doctor|mbbs|health|neet)\b/.test(q)
      ? ['medical_health']
      : (branch && categoryFor[branch]) || (slots.exam ? ['engineering_tech', 'core_engineering'] : []);
    const scored = catalog.map(c => {
      let score = careerMatchesQuery(q, c);
      if (preferredCategories.includes(c.category)) score += 4;
      for (const tag of c.tags) if (q.includes(tag.toLowerCase())) score += 2;
      return { c, score };
    }).sort((a, b) => b.score - a.score || a.c.name.localeCompare(b.c.name));
    const careers = scored.slice(0, 6).map(({ c }) => ({ careerId: c.careerId, name: c.name, category: c.category, description: c.description, tags: c.tags.slice(0, 4) }));
    const basis = branch ? `Based on ${branch}${interests.length ? ` and your interests (${interests.slice(0, 3).join(', ')})` : ''}`
      : interests.length ? `Based on your interests (${interests.slice(0, 3).join(', ')})`
        : slots.exam ? `Paths that fit a ${slots.exam} student — add your interests to your profile for a sharper list`
          : 'Popular paths — add your interests to your profile for a sharper list';
    const block: CareerOptionsBlock = { type: 'career_options', basis, careers };
    result.blocks.push(block);
    result.summary = [
      '## Career options to explore',
      `${basis}:`,
      '',
      ...careers.map(c => `- **${c.name}** — ${c.description}`),
      '',
      'Salaries and demand vary by skills, location and year, so I don\'t quote guaranteed figures. Ask me to build a roadmap for any of these.',
    ].join('\n');
    result.contextItems.push({
      type: 'tool_result', id: 'career-options', title: 'Career paths from the CareerCompass catalog',
      content: careers.map(c => `${c.name} (${c.category}): ${c.description}`).join(' | ') + ' (Shown to the student as cards below the answer.)',
    });
    result.followUps = careers.slice(0, 2).map(c => `Build a career roadmap for ${c.name}`).concat(['Which branch suits these careers?']);
  }

  // ── Profile update suggestion ───────────────────────────────────────────

  /** Offers to save facts the student just stated that differ from the saved profile. Never saves on its own. */
  private profileUpdate(ctx: ToolContext, slots: ResolvedSlots): ProfileUpdateBlock | null {
    const stated = extractSlots(ctx.query);
    const p = ctx.profile;
    const updates: ProfileUpdateBlock['updates'] = {};
    const parts: string[] = [];
    if (stated.exam && stated.rank && (stated.exam !== p.exam || stated.rank !== p.rank)) {
      updates.exam = stated.exam; updates.rank = stated.rank; parts.push(`${stated.exam} rank ${formatRank(stated.rank)}`);
    } else if (stated.rank && !stated.exam && slots.exam && stated.rank !== p.rank) {
      updates.exam = slots.exam; updates.rank = stated.rank; parts.push(`${slots.exam} rank ${formatRank(stated.rank)}`);
    }
    if (stated.category && stated.category !== 'KKR' && stated.category !== p.category) {
      updates.category = stated.category; parts.push(`category ${stated.category}`);
    }
    const profileBranches = new Set((p.preferredCourses ?? []).map(c => c.toLowerCase()));
    const newBranches = stated.branches.map(b => b.short).filter(s => !profileBranches.has(s.toLowerCase()));
    if (newBranches.length && ['college_prediction', 'alternative_branches'].includes(detectIntent(ctx.query, stated)) && !/alternative|instead/i.test(ctx.query)) {
      updates.branches = stated.branches.map(b => b.short); parts.push(`preferred branch ${updates.branches.join(', ')}`);
    }
    if (stated.location && !(p.preferredLocations ?? []).some(l => locationMatches(stated.location!, l))) {
      updates.location = stated.location; parts.push(`location ${stated.location}`);
    }
    if (stated.budgetMax && stated.budgetMax !== p.budgetMax) {
      updates.budgetMax = stated.budgetMax; parts.push(`budget ${formatInr(stated.budgetMax)}/year`);
    }
    if (!parts.length) return null;
    return { type: 'profile_update', updates, summary: `Save ${parts.join(', ')} to your profile so I remember it next time?` };
  }
}
