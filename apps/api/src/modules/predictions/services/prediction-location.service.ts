import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { College, CollegeDocument } from '../../colleges/models/college.model';
import { districtLookupValues, normalizeDistrictOptions, PredictionDistrictOption } from '../utils/district-normalizer.util';

@Injectable()
export class PredictionLocationService {
  constructor(@InjectModel(College.name) private readonly collegeModel: Model<CollegeDocument>) {}

  async getDistricts(): Promise<PredictionDistrictOption[]> {
    const districts = await this.collegeModel.distinct('district', {
      status: { $ne: 'archived' },
      district: { $type: 'string', $nin: ['', null] },
    }).exec();
    return normalizeDistrictOptions(districts);
  }

  async countActiveCollegesInDistrict(district: string): Promise<number> {
    const values = districtLookupValues(district);
    const patterns = values.map(value => new RegExp(`^${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}$`, 'i'));
    return this.collegeModel.countDocuments({
      status: { $ne: 'archived' },
      district: { $type: 'string', $in: patterns },
    }).exec();
  }
}
