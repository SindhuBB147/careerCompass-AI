import { PredictionLocationService } from '../../src/modules/predictions/services/prediction-location.service';
import { districtMatches, normalizeDistrictOptions } from '../../src/modules/predictions/utils/district-normalizer.util';

describe('PredictionLocationService', () => {
  it('discovers distinct active district values on every request and normalizes stored aliases', async () => {
    const query = { exec: jest.fn().mockResolvedValue([
      '  bengaluru   urban ', 'Bangalore Urban', 'mysuru', 'MYSURU', '', null, undefined,
    ]) };
    const collegeModel = { distinct: jest.fn().mockReturnValue(query) };
    const service = new PredictionLocationService(collegeModel as any);

    expect(await service.getDistricts()).toEqual([
      { value: 'Bengaluru Urban', label: 'Bengaluru Urban', aliases: ['Bangalore Urban', 'Bengaluru Urban'] },
      { value: 'Mysuru', label: 'Mysuru', aliases: ['Mysuru'] },
    ]);
    expect(collegeModel.distinct).toHaveBeenCalledWith('district', {
      status: { $ne: 'archived' }, district: { $type: 'string', $nin: ['', null] },
    });
    await service.getDistricts();
    expect(collegeModel.distinct).toHaveBeenCalledTimes(2);
  });

  it('returns only names actually present in the current database result', () => {
    expect(normalizeDistrictOptions(['New   District', 'new district', ' Mysuru '])).toEqual([
      { value: 'Mysuru', label: 'Mysuru', aliases: ['Mysuru'] },
      { value: 'New District', label: 'New District', aliases: ['New District'] },
    ]);
    expect(normalizeDistrictOptions([])).toEqual([]);
  });

  it('counts active colleges by their district field, matching verified aliases only', async () => {
    const countQuery = { exec: jest.fn().mockResolvedValue(4) };
    const collegeModel = { countDocuments: jest.fn().mockReturnValue(countQuery) };
    const service = new PredictionLocationService(collegeModel as any);

    await expect(service.countActiveCollegesInDistrict('Bengaluru Urban')).resolves.toBe(4);
    const [query] = collegeModel.countDocuments.mock.calls[0];
    expect(query.status).toEqual({ $ne: 'archived' });
    expect(query.district.$type).toBe('string');
    expect(query.district.$in).toEqual([/^Bengaluru\s+Urban$/i, /^Bangalore\s+Urban$/i]);
  });

  it('matches supported aliases without fuzzy matching unrelated districts', () => {
    expect(districtMatches('Bangalore Urban', 'Bengaluru Urban')).toBe(true);
    expect(districtMatches('Mysuru', 'Mys')).toBe(false);
    expect(districtMatches('Dakshin Kannada', 'Dakshina Kannada')).toBe(true);
  });
});
