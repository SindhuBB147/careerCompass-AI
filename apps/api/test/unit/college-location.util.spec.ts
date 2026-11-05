import { buildCollegeLocationSuggestions, canonicalLocation, locationMatches, normalizeLocation } from '../../src/modules/colleges/utils/college-location.util';

describe('college location normalization', () => {
  it('discovers every city represented in fixture data, including one-college cities', () => {
    const suggestions = buildCollegeLocationSuggestions([
      { id: '1', city: 'Bengaluru', district: 'Bengaluru Urban' },
      { id: '2', city: 'Mysore', district: 'Mysuru' },
      { id: '3', city: 'Turuvekere', district: 'Tumakuru' },
    ]);
    expect(suggestions.map(item => item.value)).toEqual(expect.arrayContaining(['Bengaluru', 'Bengaluru Urban', 'Mysuru', 'Tumakuru', 'Turuvekere']));
    expect(suggestions.find(item => item.value === 'Turuvekere')?.collegeCount).toBe(1);
    expect(suggestions.find(item => item.value === 'Mysuru')?.collegeCount).toBe(1);
  });

  it.each([
    ['Bangalore', 'Bengaluru'],
    ['Bagalkot', 'Bagalkote'],
    ['Hubli', 'Hubballi'],
    ['Mysore', 'Mysuru'],
  ])('matches verified city spelling %s against %s', (requested, stored) => {
    expect(locationMatches({ city: stored }, requested)).toBe(true);
  });

  it('normalizes punctuation, repeated spaces, letter case and diacritics', () => {
    expect(normalizeLocation('  MYSURU,  Urban! ')).toBe('mysuru urban');
    expect(normalizeLocation('Shivamogga')).toBe(normalizeLocation('SHIVAMOGGA'));
    expect(canonicalLocation('BANGALORE')).toBe('Bengaluru');
  });

  it('matches city, district and structured address independently and supports partial names', () => {
    expect(locationMatches({ city: 'Hubballi' }, 'hub')).toBe(true);
    expect(locationMatches({ district: 'Bagalkote' }, 'Bagalkot')).toBe(true);
    expect(locationMatches({ city: '', contact: { address: 'Near Main Road, Turuvekere, Karnataka' } }, 'Turuve')).toBe(true);
    expect(locationMatches({ city: 'Tumakuru' }, 'Turuvekere')).toBe(false);
  });
});
