import { Injectable, Logger } from '@nestjs/common';
import { UserRepository } from '../../users/repositories/user.repository';
import { CollegeRepository } from '../../colleges/repositories/college.repository';
import { CutoffService } from '../../cutoffs/cutoff.service';
import { PredictionService } from '../../predictions/services/prediction.service';
import { ScholarshipService } from '../../scholarships/services/scholarship.service';
import { FinancialDashboardService } from '../../financial-planning/services/financial-dashboard.service';
import { RoadmapGeneratorService } from '../../roadmap/services/roadmap-generator.service';
import { NotificationService } from '../../notifications/services/notification.service';
import { ReportGeneratorService } from '../../student-reports/services/report-generator.service';
import { REPORT_TYPE_LABELS } from '../../student-reports/report-labels';
import { StructuredContextItem } from '../../../common/ai-client/ai-service.client';
import { buildStudentContext } from '../../../common/utils/student-context.util';
import { RememberedSlots } from './conversation-memory.service';
import type { AttachmentContextSource } from './counsellor-attachment.service';
import { selectAttachmentExcerpt } from './attachment-excerpt.util';

const TOPIC_KEYWORDS: Record<string, string[]> = {
  admissions: ['college', 'cutoff', 'rank', 'admission', 'admit', 'safe', 'chance', 'seat', 'compare', 'counselling', 'counseling', 'branch', 'choice'],
  scholarship: ['scholarship', 'qualify', 'eligible', 'eligibility', 'document', 'deadline', 'award'],
  financial: ['fee', 'cost', 'hostel', 'loan', 'emi', 'roi', 'budget', 'expense', 'afford', 'tuition'],
  career: ['skill', 'certification', 'internship', 'career', 'roadmap', 'job', 'placement prep'],
};

// ── Query slot detection for verified-cutoff grounding ─────────────────────
// Explicit codes as students type them ("GM", "2AG", "KKR"…), matched as
// whole words, case-insensitively.
const CATEGORY_CODES = ['GM', 'GMK', 'GMR', '1G', '1K', '1R', '2AG', '2AK', '2AR', '2BG', '2BK', '2BR', '3AG', '3AK', '3AR',
  '3BG', '3BK', '3BR', 'SCG', 'SCK', 'SCR', 'STG', 'STK', 'STR', 'KKR'];
// Profile / shorthand category -> KCET cutoff category code.
const KCET_CATEGORY_FROM_PROFILE: Record<string, string> = {
  GM: 'GM', GENERAL: 'GM', SC: 'SCG', ST: 'STG', 'CAT-1': '1G', CAT1: '1G', '1': '1G', '2A': '2AG', '2B': '2BG', '3A': '3AG', '3B': '3BG',
};
// [question pattern, cutoff courseName pattern, label]
const BRANCH_PATTERNS: [RegExp, RegExp, string][] = [
  [/\b(cse|computer science)\b/i, /computer science/i, 'Computer Science'],
  [/\b(ise|information science)\b/i, /information science/i, 'Information Science'],
  [/\b(ece|electronics (and|&) communication)\b/i, /electronics\s*(and|&)?\s*communication/i, 'Electronics & Communication'],
  [/\b(eee|electrical)\b/i, /electrical/i, 'Electrical & Electronics'],
  [/\b(ai ?(&|and)? ?ml|aiml|artificial intelligence|machine learning)\b/i, /artificial intelligence|machine learning/i, 'AI / ML'],
  [/\bdata science\b/i, /data science/i, 'Data Science'],
  [/\b(mech|mechanical)\b/i, /mechanical/i, 'Mechanical'],
  [/\bcivil\b/i, /civil/i, 'Civil'],
  [/\b(biotech|biotechnology)\b/i, /bio\s*-?\s*tech/i, 'Biotechnology'],
  [/\b(aero|aerospace|aeronautical)\b/i, /aero/i, 'Aerospace / Aeronautical'],
  [/\bchemical\b/i, /chemical/i, 'Chemical'],
];

export function detectExamInQuery(query: string): 'KCET' | 'COMEDK' | 'NEET' | null {
  if (/\bcomedk\b/i.test(query)) return 'COMEDK';
  if (/\bneet\b/i.test(query)) return 'NEET';
  if (/\b(kcet|kea|cet)\b/i.test(query)) return 'KCET';
  return null;
}

export function detectCategoryInQuery(query: string): string | null {
  for (const code of CATEGORY_CODES) {
    if (new RegExp(`(^|[^a-z0-9])${code}([^a-z0-9]|$)`, 'i').test(query)) return code;
  }
  if (/\bgeneral (merit|category)\b/i.test(query)) return 'GM';
  // Case-sensitive: "SC"/"ST" as typed codes, not "St." in a college name.
  if (/\bSC\b/.test(query)) return 'SCG';
  if (/\bST\b/.test(query)) return 'STG';
  if (/\bcat(egory)?[\s-]*1\b/i.test(query)) return '1G';
  const m = query.match(/\b([23][ab])\b/i);
  return m ? `${m[1].toUpperCase()}G` : null;
}

export function detectBranchInQuery(query: string): { pattern: RegExp; label: string } | null {
  const hit = BRANCH_PATTERNS.find(([q]) => q.test(query));
  return hit ? { pattern: hit[1], label: hit[2] } : null;
}

// Per-file share of the ai-service prompt's context budget
// (prompt_builder.build_system_prompt, max_context_chars=6000).
export const ATTACHMENT_EXCERPT_CHARS = 4000;
// "attached"/"uploaded" anywhere, or a file word owned by the student ("my
// marks card", "this pdf"). A bare "documents" is an admissions question.
// Keep in sync with _ATTACHMENT_REFERENCE in ai-service's fallback_provider.py.
const ATTACHMENT_REFERENCE = /\b(attach\w*|upload\w*)\b|\b(my|this|that)\s+(?:\w+\s+){0,2}(files?|documents?|docs?|docx|pdf|txt|marks? ?(card|sheet|memo)s?|marksheets?|grade ?cards?|score ?cards?|transcripts?|resume|cv|report ?cards?)\b/i;

export function queryRefersToAttachment(query: string): boolean {
  return ATTACHMENT_REFERENCE.test(query);
}

/**
 * Turns the student's own conversation attachments into structured-context
 * items of type "attachment". The content is the file's extracted text,
 * unchanged. Long files are cut to the query-relevant excerpt
 * (selectAttachmentExcerpt), never paraphrased.
 */
export function buildAttachmentContextItems(sources: AttachmentContextSource[], query: string): StructuredContextItem[] {
  return sources.map(s => {
    const { excerpt, partial } = selectAttachmentExcerpt(s.text, query, ATTACHMENT_EXCERPT_CHARS);
    const pages = s.pageCount ? `, ${s.pageCount} page${s.pageCount === 1 ? '' : 's'}` : '';
    return {
      type: 'attachment',
      id: s.attachmentId,
      title: `Attached file: ${s.filename} (${s.kind.toUpperCase()}${pages})`,
      content: partial || s.truncated
        ? `${excerpt}\n(Excerpt — only part of this file's text is shown.)`
        : excerpt,
    };
  });
}

export interface AggregatedContext {
  studentContext: Record<string, unknown>;
  structuredContext: StructuredContextItem[];
}

/**
 * Gathers the "structured context" the AI Counsellor prompt is grounded
 * in — student profile plus whatever platform data (colleges, cutoffs,
 * scholarships, predictions, financial estimates, roadmap) is relevant to
 * the current query. Every field comes from the platform's own
 * repositories/services (never invented), matching the guardrail that the
 * LLM must not fabricate facts.
 */
@Injectable()
export class ContextAggregatorService {
  private readonly logger = new Logger('ContextAggregatorService');

  constructor(
    private readonly userRepo: UserRepository,
    private readonly collegeRepo: CollegeRepository,
    private readonly cutoffService: CutoffService,
    private readonly predictionService: PredictionService,
    private readonly scholarshipService: ScholarshipService,
    private readonly financialDashboardService: FinancialDashboardService,
    private readonly roadmapGeneratorService: RoadmapGeneratorService,
    private readonly notificationService: NotificationService,
    private readonly reportGeneratorService: ReportGeneratorService,
  ) {}

  async gather(
    userId: string, query: string, rememberedSlots?: RememberedSlots, attachments: AttachmentContextSource[] = [],
  ): Promise<AggregatedContext> {
    const user = await this.userRepo.findById(userId);
    const topics = this.detectTopics(query);
    const structuredContext: StructuredContextItem[] = [];

    const studentContext = buildStudentContext(user) as unknown as Record<string, unknown>;

    if (rememberedSlots && Object.values(rememberedSlots).some(v => v !== undefined && v !== false)) {
      structuredContext.push({
        type: 'memory',
        id: `memory-${userId}`,
        title: 'Remembered from this conversation',
        content: `The student previously mentioned, in this or an earlier session: ${this.summarizeSlots(rememberedSlots)}. ` +
          'Use this as context for the current question — do not ask the student to repeat it unless the current question conflicts with it.',
      });
    }

    // Colleges — cheap and broadly relevant, so always attempted. The search
    // query is augmented with remembered course/city facts the student
    // mentioned in an earlier turn but didn't repeat in this literal message
    // (e.g. "recommend colleges" after an earlier "I want CSE in Bangalore").
    let matchedColleges: any[] = [];
    let mentionedColleges: any[] = [];
    try {
      // Colleges the question actually names ("…at RV College of
      // Engineering", "RVCE vs BMSCE") come first. search() matches the
      // whole query string against names, so for a natural-language
      // question it found nothing and the counsellor got no college data.
      mentionedColleges = await this.collegeRepo.findMentionedInText(query, 3);
      if (mentionedColleges.length) {
        matchedColleges = mentionedColleges;
      } else {
        const augmentedQuery = this.augmentQuery(query, rememberedSlots);
        const result = await this.collegeRepo.search({ q: augmentedQuery, page: 1, limit: 3 });
        matchedColleges = result.results ?? [];
      }
      for (const college of matchedColleges) {
        const latestPlacement = [...(college.placementSummary ?? [])].sort((a: any, b: any) => b.year - a.year)[0];
        const pkg = latestPlacement?.medianPackage ?? latestPlacement?.averagePackage;
        const placementText = latestPlacement
          ? `Placement ${latestPlacement.year}: ` + [
            latestPlacement.placementPercentage != null ? `${latestPlacement.placementPercentage}% placed` : null,
            pkg != null ? `${latestPlacement.medianPackage != null ? 'median' : 'average'} package ₹${pkg} LPA` : null,
            latestPlacement.highestPackage != null ? `highest ₹${latestPlacement.highestPackage} LPA` : null,
          ].filter(Boolean).join(', ') + '.'
          : 'No placement data on file.';
        structuredContext.push({
          type: 'college',
          id: String(college._id ?? college.id),
          title: college.name,
          content: `${college.name}, ${college.city ?? college.state}. Type: ${college.collegeType ?? 'N/A'}. NIRF rank: ${college.accreditation?.nirfRank ?? 'N/A'}, NAAC: ${college.accreditation?.naac ?? 'N/A'}. ` +
            `Courses: ${(college.courses ?? []).map((c: any) => c.name).join(', ') || 'N/A'}. ` + placementText,
        });
      }
    } catch (err) {
      this.logger.warn(`College lookup failed: ${(err as Error).message}`);
    }

    if (topics.has('admissions') && mentionedColleges.length) {
      await this.addVerifiedCutoffsForMentionedColleges(query, user, mentionedColleges, structuredContext);
    }

    if (topics.has('admissions') && user) {
      await this.addPredictionsAndCutoffs(userId, user, matchedColleges, structuredContext);
    }

    if (topics.has('scholarship') && user) {
      try {
        const matches = await this.scholarshipService.getMatched(userId);
        for (const s of matches.slice(0, 4)) {
          structuredContext.push({
            type: 'scholarship',
            id: String((s as any)._id ?? (s as any).id),
            title: s.name,
            content: `${s.name} (${s.provider}). ${s.description ?? ''} Award: ${s.awardAmount.type === 'percentage' ? `${s.awardAmount.value}% fee waiver` : `₹${s.awardAmount.value}`}. Deadline: ${new Date(s.applicationDeadline).toDateString()}.`,
          });
        }
      } catch (err) {
        this.logger.warn(`Scholarship match failed: ${(err as Error).message}`);
      }
    }

    if (topics.has('financial') && matchedColleges.length > 0) {
      try {
        const college = matchedColleges[0];
        const course = this.pickCourse(college, user);
        if (course) {
          const collegeId = String(college._id ?? college.id);
          // getDashboard() already calls PredictionService.getRoi() internally
          // and returns it as `roi` — reuse that instead of a second call, so
          // ROI context (previously never surfaced to the AI Counsellor at
          // all) comes for free alongside the cost breakdown.
          const dashboard = await this.financialDashboardService.getDashboard(userId, {
            collegeId, courseId: course.courseId,
            hostelRequired: user?.preferences?.hostelRequired ?? true,
          });
          structuredContext.push({
            type: 'financial',
            id: `financial-${collegeId}`,
            title: `Estimated cost at ${college.name}`,
            content: `Total program cost (${dashboard.feeBreakdown.durationYears} years): ₹${dashboard.feeBreakdown.totalProgramCost}. ` +
              `Estimated scholarship savings: ₹${dashboard.scholarshipSavings.totalEstimatedSavings}. ` +
              `Net financial burden: ₹${dashboard.netFinancialBurden}. ` +
              `Estimated loan needed: ₹${dashboard.loanAmountNeeded}` + (dashboard.estimatedEmi > 0 ? ` (EMI ≈ ₹${dashboard.estimatedEmi}/month).` : '.'),
          });
          if (dashboard.roi.projectedPackageAnnual > 0) {
            structuredContext.push({
              type: 'roi',
              id: `roi-${collegeId}`,
              title: `Return on investment at ${college.name}`,
              content: `Expected salary after graduation: ₹${dashboard.roi.projectedPackageAnnual}/year (placement rate: ${dashboard.roi.placementPercentage ?? 'N/A'}%). ` +
                `Payback period: ${dashboard.roi.paybackYears} years. Estimated 10-year ROI: ${dashboard.roi.roiPercent}%.`,
            });
          }
        }
      } catch (err) {
        this.logger.warn(`Financial dashboard failed: ${(err as Error).message}`);
      }
    }

    if (topics.has('career') && user) {
      try {
        const roadmap = await this.roadmapGeneratorService.getOrGenerate(userId);
        if (roadmap) {
          const milestones = roadmap.phases.flatMap(p => p.milestones.map(m => ({ ...m, phaseLabel: p.label })));
          const incomplete = milestones.filter(m => m.status !== 'completed' && m.status !== 'locked')
            .sort((a, b) => (a.priority === b.priority ? 0 : a.priority === 'high' ? -1 : 1));
          const nextUp = incomplete.slice(0, 6);
          const completedCount = milestones.filter(m => m.status === 'completed').length;
          const milestoneSummary = nextUp.map(m => `${m.phaseLabel} (${m.category}, ${m.priority} priority): ${m.title} — ${m.description}`).join(' | ');
          structuredContext.push({
            type: 'roadmap',
            id: `roadmap-${userId}`,
            title: `Career roadmap for ${roadmap.careerName}`,
            content: `Progress: ${completedCount}/${milestones.length} milestones completed (${roadmap.analytics?.completionPercent ?? 0}%). Next up — ${milestoneSummary}`,
          });
        }
      } catch (err) {
        this.logger.warn(`Roadmap generation failed: ${(err as Error).message}`);
      }
    }

    if (topics.has('admissions')) {
      try {
        const { notifications } = await this.notificationService.listForUser(userId, { isRead: false }, 1, 5);
        for (const n of notifications) {
          structuredContext.push({
            type: 'notification',
            id: String(n._id ?? n.id),
            title: n.title,
            content: `${n.message} (${n.priority} priority, ${n.category}, ${new Date(n.scheduledFor ?? n.sentAt ?? Date.now()).toDateString()}).`,
          });
        }
      } catch (err) {
        this.logger.warn(`Notification lookup failed: ${(err as Error).message}`);
      }
    }

    // Reports — cheap indexed query, always attempted like colleges, so the
    // counsellor can reference "your report from last week" when relevant.
    try {
      const reports = await this.reportGeneratorService.listRecentForUser(userId, 3);
      for (const r of reports) {
        structuredContext.push({
          type: 'report',
          id: String(r._id ?? r.id),
          title: REPORT_TYPE_LABELS[r.reportType] ?? r.reportType,
          content: `Generated ${new Date(r.generatedAt).toDateString()} (${r.format.toUpperCase()} format). Available for the student to re-download from Reports.`,
        });
      }
    } catch (err) {
      this.logger.warn(`Report lookup failed: ${(err as Error).message}`);
    }

    // The student's own files for this conversation. They go first when
    // this message carries them or the question points at a file, so they
    // fit within ai-service's context budget. Otherwise they go last and
    // platform data takes priority.
    if (attachments.length) {
      const items = buildAttachmentContextItems(attachments, query);
      if (attachments.some(a => a.current) || queryRefersToAttachment(query)) structuredContext.unshift(...items);
      else structuredContext.push(...items);
    }

    return { studentContext, structuredContext };
  }

  /**
   * Verified cutoff rows for colleges the student named, using the exam /
   * category / branch from the question itself (falling back to the
   * profile, then KCET + GM). Independent of exam profiles, so "what was
   * RVCE's CSE closing rank for GM?" is grounded even for a new student.
   * When nothing matches, an explicit "no verified record" item is added so
   * the answer can say exactly what is missing instead of guessing.
   */
  private async addVerifiedCutoffsForMentionedColleges(
    query: string,
    user: any,
    colleges: any[],
    structuredContext: StructuredContextItem[],
  ): Promise<void> {
    const examCode = detectExamInQuery(query) ?? (user?.examProfiles?.[0]?.examCode as string | undefined) ?? 'KCET';
    if (examCode === 'NEET') return; // NEET cutoffs are exposed through the predictor, not per college here.
    const profileCategory = String(user?.examProfiles?.find((p: any) => p.examCode === examCode)?.categoryUsed ?? user?.category ?? '').toUpperCase();
    const category = detectCategoryInQuery(query)
      ?? (examCode === 'COMEDK' ? (profileCategory === 'KKR' ? 'KKR' : 'GM') : KCET_CATEGORY_FROM_PROFILE[profileCategory] ?? 'GM');
    const branch = detectBranchInQuery(query);

    for (const college of colleges.slice(0, 2)) {
      const collegeId = String(college._id ?? college.id);
      try {
        const rows = await this.cutoffService.findCollegeCutoffsForContext(collegeId, {
          examCode, category, coursePattern: branch?.pattern, limit: 60,
        });
        const scope = `${examCode} ${category}${branch ? ` ${branch.label}` : ''}`;
        if (!rows.length) {
          structuredContext.push({
            // Distinct type so the AI service can tell "checked, nothing
            // verified" apart from real cutoff rows.
            type: 'cutoff_missing',
            id: `cutoff-none-${collegeId}-${examCode}-${category}`,
            title: `No verified ${scope} cutoff at ${college.name}`,
            content: `CareerCompass has no verified ${scope} closing-rank record for ${college.name}. Do not estimate one.`,
          });
          continue;
        }
        // Group rounds under course + year: "Computer Science Engineering (2023): R1 242, R2 260, R3 281".
        const groups = new Map<string, { label: string; rounds: string[] }>();
        for (const row of rows as any[]) {
          const key = `${row.courseName ?? row.courseId}|${row.year}`;
          const group = groups.get(key) ?? { label: `${row.courseName ?? row.courseId} (${row.year})`, rounds: [] };
          group.rounds.push(`R${row.round ?? '?'} ${Number(row.closingRank).toLocaleString('en-IN')}`);
          groups.set(key, group);
        }
        const lines = [...groups.values()].slice(0, 8).map(g => `${g.label}: ${g.rounds.join(', ')}`);
        const sourceFile = (rows as any[]).find(r => r.metadata?.sourceFile)?.metadata?.sourceFile;
        structuredContext.push({
          type: 'cutoff',
          id: `cutoff-${collegeId}-${examCode}-${category}${branch ? `-${branch.label}` : ''}`,
          title: `Verified ${scope} closing ranks at ${college.name}`,
          content: `${lines.join('; ')}.` + (sourceFile ? ` Source: official counselling cutoff list (${sourceFile}).` : ''),
        });
      } catch (err) {
        this.logger.warn(`Verified cutoff lookup failed for ${college.name}: ${(err as Error).message}`);
      }
    }
  }

  private async addPredictionsAndCutoffs(
    userId: string,
    user: any,
    matchedColleges: any[],
    structuredContext: StructuredContextItem[],
  ): Promise<void> {
    for (const college of matchedColleges.slice(0, 2)) {
      const course = this.pickCourse(college, user);
      if (!course) continue;

      const examProfile = (user.examProfiles ?? []).find((ep: any) => course.examsAccepted?.includes(ep.examCode));
      if (!examProfile) continue;

      try {
        const prediction = await this.predictionService.getPrediction(userId, String(college._id ?? college.id), course.courseId, examProfile.examCode);
        structuredContext.push({
          type: 'prediction',
          id: `pred-${college._id}-${course.courseId}`,
          title: `Admission probability: ${course.name} at ${college.name}`,
          content: `${prediction.probabilityBand} chance (${prediction.probabilityPercent}%). Trending closing rank: ${prediction.rationale.trendingClosingRank}, your rank: ${prediction.rationale.studentRank}. Confidence: ${prediction.rationale.confidenceLevel}.`,
        });
      } catch (err) {
        this.logger.warn(`Prediction failed for ${college.name}/${course.courseId}: ${(err as Error).message}`);
      }

      try {
        const trend = await this.cutoffService.getTrend(
          String(college._id ?? college.id), course.courseId, examProfile.examCode, examProfile.categoryUsed ?? user.category ?? 'General',
        );
        if (trend.length > 0) {
          const trendText = trend.map((t: any) => `${t.year} R${t.round}: closing rank ${t.closingRank}`).join(', ');
          structuredContext.push({
            type: 'cutoff',
            id: `cutoff-${college._id}-${course.courseId}`,
            title: `${course.name} cutoff trend at ${college.name} (${examProfile.examCode})`,
            content: `Historical closing ranks — ${trendText}.`,
          });
        }
      } catch (err) {
        this.logger.warn(`Cutoff trend failed for ${college.name}/${course.courseId}: ${(err as Error).message}`);
      }
    }
  }

  private augmentQuery(query: string, rememberedSlots?: RememberedSlots): string {
    if (!rememberedSlots) return query;
    const lowered = query.toLowerCase();
    const additions = [rememberedSlots.discipline, rememberedSlots.city]
      .filter((term): term is string => !!term && !lowered.includes(term.toLowerCase()));
    return additions.length > 0 ? `${query} ${additions.join(' ')}` : query;
  }

  private summarizeSlots(slots: RememberedSlots): string {
    const parts: string[] = [];
    if (slots.discipline) parts.push(`course: ${slots.discipline}`);
    if (slots.city) parts.push(`preferred city: ${slots.city}`);
    if (slots.examCode) parts.push(`exam: ${slots.examCode}`);
    if (slots.category) parts.push(`category: ${slots.category}`);
    if (slots.budgetMax) parts.push(`budget: ₹${slots.budgetMax}`);
    if (slots.collegeType) parts.push(`college type: ${slots.collegeType}`);
    if (slots.hostelRequired) parts.push('needs hostel');
    if (slots.placementFocus) parts.push('cares about placements');
    if (slots.scholarshipFocus) parts.push('interested in scholarships');
    if (slots.roiFocus) parts.push('interested in ROI');
    return parts.join(', ');
  }

  private pickCourse(college: any, user: any): any {
    const courses = college.courses ?? [];
    if (courses.length === 0) return null;
    const preferred = user?.preferences?.preferredCourses?.[0]?.toLowerCase();
    if (preferred) {
      const match = courses.find((c: any) => c.name.toLowerCase().includes(preferred));
      if (match) return match;
    }
    return courses[0];
  }

  private detectTopics(query: string): Set<string> {
    const lowered = query.toLowerCase();
    const topics = new Set<string>();
    for (const [topic, keywords] of Object.entries(TOPIC_KEYWORDS)) {
      if (keywords.some(kw => lowered.includes(kw))) topics.add(topic);
    }
    // No default topic: a career or general question must not be padded with
    // the student's admission predictions and cutoffs, which made unrelated
    // questions receive the same admissions-shaped context (and answers).
    return topics;
  }
}
