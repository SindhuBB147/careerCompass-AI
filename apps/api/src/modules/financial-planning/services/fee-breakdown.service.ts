import { Injectable } from '@nestjs/common';
import { CollegeService } from '../../colleges/services/college.service';
import { CourseNotFoundException } from '../../colleges/colleges.exceptions';
import { FeeBreakdownRequestDto } from '../dto/fee-breakdown.dto';
import { decomposeFeeIntoLineItems, ProgramFeeBreakdown } from '../utils/fee-breakdown.util';
import { estimateLivingCost, resolveCityTier } from '../utils/living-cost.util';
import { CITY_COST_TIERS, estimateAcademicFeePerYear, inferDurationYears } from '../utils/financial-config';

@Injectable()
export class FeeBreakdownService {
  constructor(private readonly collegeService: CollegeService) {}

  async getFeeBreakdown(dto: FeeBreakdownRequestDto): Promise<ProgramFeeBreakdown> {
    const college = await this.collegeService.getDetail(dto.collegeId);
    const course = college.courses.find((c: any) => c.courseId === dto.courseId.toUpperCase());
    if (!course) throw new CourseNotFoundException();

    const dbFee = (course as any).feePerYear
      || (college as any).feeBreakdown?.tuitionFee
      || (college as any).feeBreakdown?.totalAnnualFee
      || 0;
    const academicFeePerYear = dbFee > 0
      ? dbFee
      : estimateAcademicFeePerYear({
          collegeType: (college as any).collegeType,
          degreeType: (course as any).degreeType,
          courseName: (course as any).name,
        });

    const tier = CITY_COST_TIERS[resolveCityTier(college.city)];
    const dbHostelFee = (college as any).feeBreakdown?.hostelFee ?? 0;
    const dbMessFee = (college as any).feeBreakdown?.messFee ?? 0;
    const hostelFeeEstimated = dto.hostelRequired && !(dbHostelFee > 0);
    const messFeeEstimated = dto.hostelRequired && !(dbMessFee > 0);
    const hostelFeePerYear = dbHostelFee > 0 ? dbHostelFee : tier.hostelMonthly * 12;
    const messFeePerYear = dbMessFee > 0 ? dbMessFee : tier.foodMessMonthly * 12;
    const otherChargesPerYear = (college as any).feeBreakdown?.otherCharges ?? 0;

    const livingCostNonHostelPerYear = dto.hostelRequired
      ? 0
      : estimateLivingCost({
          city: college.city,
          accommodationType: dto.accommodationType ?? 'day_scholar',
          transportPreference: dto.transportPreference,
        }).totalAnnual;

    return decomposeFeeIntoLineItems({
      academicFeePerYear,
      hostelFeePerYear,
      messFeePerYear,
      otherChargesPerYear,
      durationYears: inferDurationYears({
        durationYears: (course as any).durationYears,
        degreeType: (course as any).degreeType,
        courseName: (course as any).name,
      }),
      isHosteller: dto.hostelRequired,
      livingCostNonHostelPerYear,
      includeLaptop: dto.includeLaptop,
      hostelFeeEstimated,
      messFeeEstimated,
    });
  }
}
