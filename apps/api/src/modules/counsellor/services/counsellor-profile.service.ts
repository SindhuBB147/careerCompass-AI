import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { UserRepository } from '../../users/repositories/user.repository';
import { DomainException } from '../../../common/filters/domain.exception';
import { UpdateCounsellorProfileDto } from '../dto/counsellor.dto';
import {
  ProfileSlots, extractCategory, extractExam, extractRank, normalizeProfileCategory,
} from './counsellor-slots.util';

export interface CounsellorProfile {
  exam: string | null;
  rank: number | null;
  examYear: number | null;
  category: string | null;
  horizontalReservations: string[];
  preferredBranches: string[];
  preferredLocations: string[];
  budgetMax: number | null;
  hostelRequired: boolean;
  familyIncomeAnnual: number | null;
  interests: string[];
  careerGoal: string | null;
  /** Facts the counsellor needs for personalised admission answers that are still empty. */
  missing: Array<'exam' | 'rank' | 'category' | 'branches' | 'location' | 'budget' | 'interests'>;
  memoryEnabled: boolean;
}

export interface DetectedDocumentDetails {
  exam?: string;
  rank?: number;
  category?: string;
}

const KCET_PROFILE_CATEGORIES = ['GM', 'SC', 'ST', 'Cat-1', '2A', '2B', '3A', '3B', 'EWS'];
const SUPPORTED_PROFILE_EXAMS = ['KCET', 'COMEDK', 'NEET'];

/**
 * Picks a rank/exam/category out of a student's uploaded document text (a
 * rank card, allotment letter…). Only returns values found next to a label
 * ("Rank", "Category") — the student confirms before anything is saved.
 */
export function detectDocumentDetails(text: string): DetectedDocumentDetails {
  const head = text.slice(0, 6000);
  const details: DetectedDocumentDetails = {};
  const exam = extractExam(head);
  if (exam) details.exam = exam;
  // The first labelled line that yields a rank (a card's title "KCET 2026 RANK CARD" doesn't).
  for (const line of head.split('\n')) {
    if (!/\brank\b/i.test(line) || !/\d/.test(line)) continue;
    const rank = extractRank(line);
    if (rank) { details.rank = rank; break; }
  }
  const categoryLine = head.split('\n').find(line => /\b(category|seat type|claimed)\b/i.test(line));
  const category = categoryLine ? extractCategory(categoryLine.replace(/.*?(category|seat type|claimed)\s*[:\-]?/i, '')) : undefined;
  if (category) details.category = category.category;
  return details;
}

/**
 * The AI Counsellor's view of the student profile. It reads and writes the
 * existing User fields (examProfiles, categoryReservation, preferences,
 * aiPersonalization) — the same ones onboarding and the profile page use —
 * so there is a single source of truth and no counsellor-only copy.
 */
@Injectable()
export class CounsellorProfileService {
  constructor(private readonly userRepo: UserRepository) {}

  primaryExamProfile(user: any): { examCode: string; rank: number; year?: number; categoryUsed?: string } | undefined {
    const profiles: any[] = (user?.examProfiles ?? []).filter((p: any) => SUPPORTED_PROFILE_EXAMS.includes(String(p.examCode).toUpperCase()));
    const preferred = String(user?.preferences?.preferredExam ?? '').toUpperCase();
    return profiles.find(p => p.examCode === preferred && p.rank > 0) ?? profiles.find(p => p.rank > 0) ?? profiles[0];
  }

  toProfileSlots(user: any): ProfileSlots {
    if (!user) return {};
    const exam = this.primaryExamProfile(user);
    const category = exam?.examCode === 'COMEDK' && exam.categoryUsed === 'KKR'
      ? 'KKR'
      : normalizeProfileCategory(user.categoryReservation?.reservationCategory) ?? normalizeProfileCategory(exam?.categoryUsed) ?? normalizeProfileCategory(user.category);
    return {
      exam: exam?.examCode ?? user.preferences?.preferredExam,
      rank: exam?.rank && exam.rank > 0 ? exam.rank : undefined,
      category,
      horizontalReservations: user.categoryReservation?.horizontalReservations ?? [],
      preferredCourses: user.preferences?.preferredCourses ?? [],
      preferredLocations: user.preferences?.preferredCities ?? [],
      budgetMax: user.preferences?.budgetMax,
      hostelRequired: user.preferences?.hostelRequired,
    };
  }

  toCounsellorProfile(user: any): CounsellorProfile {
    const slots = this.toProfileSlots(user);
    const exam = this.primaryExamProfile(user);
    const interests: string[] = user?.aiPersonalization?.interestAreas ?? [];
    const profile: CounsellorProfile = {
      exam: slots.exam ?? null,
      rank: slots.rank ?? null,
      examYear: exam?.year ?? null,
      category: slots.category ?? null,
      horizontalReservations: slots.horizontalReservations ?? [],
      preferredBranches: slots.preferredCourses ?? [],
      preferredLocations: slots.preferredLocations ?? [],
      budgetMax: slots.budgetMax ?? null,
      hostelRequired: Boolean(slots.hostelRequired),
      familyIncomeAnnual: user?.familyIncomeAnnual ?? null,
      interests,
      careerGoal: user?.aiPersonalization?.careerGoal ?? null,
      missing: [],
      memoryEnabled: user?.aiPersonalization?.conversationMemoryEnabled !== false,
    };
    if (!profile.exam) profile.missing.push('exam');
    if (!profile.rank) profile.missing.push('rank');
    if (!profile.category) profile.missing.push('category');
    if (!profile.preferredBranches.length) profile.missing.push('branches');
    if (!profile.preferredLocations.length) profile.missing.push('location');
    if (!profile.budgetMax) profile.missing.push('budget');
    if (!interests.length && !profile.careerGoal) profile.missing.push('interests');
    return profile;
  }

  async getProfile(userId: string): Promise<CounsellorProfile> {
    const user = await this.userRepo.findById(userId);
    if (!user) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Profile not found.' });
    return this.toCounsellorProfile(user);
  }

  async updateProfile(userId: string, dto: UpdateCounsellorProfileDto): Promise<CounsellorProfile> {
    const user = await this.userRepo.findById(userId);
    if (!user) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Profile not found.' });

    const exam = dto.exam?.toUpperCase();
    if (dto.rank !== undefined && !exam && !this.primaryExamProfile(user)) {
      throw new DomainException('VALIDATION_ERROR', 'Choose the exam this rank is for.', HttpStatus.BAD_REQUEST);
    }
    if (exam) {
      const existing = (user.examProfiles ?? []).find(p => p.examCode === exam);
      const categoryUsed = exam === 'COMEDK' && dto.category === 'KKR' ? 'KKR' : undefined;
      if (existing) {
        if (dto.rank !== undefined || dto.examYear !== undefined || categoryUsed) {
          await this.userRepo.updateExamProfile(userId, exam, {
            ...(dto.rank !== undefined ? { rank: dto.rank } : {}),
            ...(dto.examYear !== undefined ? { year: dto.examYear } : {}),
            ...(categoryUsed ? { categoryUsed } : {}),
          });
        }
      } else if (dto.rank !== undefined) {
        await this.userRepo.addExamProfileIfNotExists(userId, {
          examCode: exam, year: dto.examYear ?? new Date().getFullYear(), rank: dto.rank, categoryUsed, status: 'active',
        } as any);
      }
    } else if (dto.rank !== undefined) {
      const primary = this.primaryExamProfile(user)!;
      await this.userRepo.updateExamProfile(userId, primary.examCode, { rank: dto.rank });
    }

    const fields: Record<string, unknown> = {};
    if (exam) fields['preferences.preferredExam'] = exam;
    if (dto.category !== undefined && dto.category !== 'KKR') {
      if (dto.category && !KCET_PROFILE_CATEGORIES.includes(dto.category)) {
        throw new DomainException('VALIDATION_ERROR', `Category must be one of ${KCET_PROFILE_CATEGORIES.join(', ')} (or KKR for COMEDK).`, HttpStatus.BAD_REQUEST);
      }
      fields['categoryReservation.reservationCategory'] = dto.category;
    }
    if (dto.horizontalReservations !== undefined) fields['categoryReservation.horizontalReservations'] = dto.horizontalReservations;
    if (dto.preferredBranches !== undefined) fields['preferences.preferredCourses'] = dto.preferredBranches;
    if (dto.preferredLocations !== undefined) fields['preferences.preferredCities'] = dto.preferredLocations;
    if (dto.budgetMax !== undefined) fields['preferences.budgetMax'] = dto.budgetMax;
    if (dto.hostelRequired !== undefined) fields['preferences.hostelRequired'] = dto.hostelRequired;
    if (dto.familyIncomeAnnual !== undefined) fields.familyIncomeAnnual = dto.familyIncomeAnnual;
    if (dto.interests !== undefined) fields['aiPersonalization.interestAreas'] = dto.interests;
    if (dto.careerGoal !== undefined) fields['aiPersonalization.careerGoal'] = dto.careerGoal;
    if (Object.keys(fields).length) await this.userRepo.updateProfile(userId, fields as any);

    return this.getProfile(userId);
  }
}
