const VERIFIED_DISTRICT_ALIASES = [
  ['Bagalkot', 'Bagalkote'],
  ['Bengaluru Urban', 'Bangalore Urban'],
  ['Bengaluru Rural', 'Bangalore Rural'],
  ['Dakshina Kannada', 'Dakshin Kannada'],
  ['Chikkamagaluru', 'Chikkamagalur'],
  ['Chikkaballapura', 'Chikkaballapur'],
  ['Davanagere', 'Davangere'],
] as const;

export interface PredictionDistrictOption {
  value: string;
  label: string;
  aliases: string[];
}

export function normalizeDistrictValue(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

function cleanDistrictLabel(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase()
    .replace(/(^|\s)[a-z]/g, letter => letter.toLocaleUpperCase());
}

function aliasGroup(value: string): readonly string[] | undefined {
  const key = normalizeDistrictValue(value);
  return VERIFIED_DISTRICT_ALIASES.find(group => group.some(alias => normalizeDistrictValue(alias) === key));
}

export function districtLookupValues(value: string): string[] {
  return [...(aliasGroup(value) ?? [value])].map(cleanDistrictLabel).filter(Boolean);
}

export function normalizeDistrictOptions(values: unknown[]): PredictionDistrictOption[] {
  const unique = new Map<string, { value: string; label: string; aliases: Map<string, string> }>();
  for (const value of values) {
    if (typeof value !== 'string' || !value.trim()) continue;
    const cleaned = cleanDistrictLabel(value);
    const group = aliasGroup(cleaned);
    const canonical = group?.[0] ?? cleaned;
    const key = normalizeDistrictValue(canonical);
    const option = unique.get(key) ?? { value: canonical, label: canonical, aliases: new Map<string, string>() };
    (group ?? [canonical]).forEach(alias => option.aliases.set(normalizeDistrictValue(alias), alias));
    unique.set(key, option);
  }
  return [...unique.values()]
    .map(option => ({ ...option, aliases: [...option.aliases.values()].sort((left, right) => left.localeCompare(right)) }))
    .sort((left, right) => left.label.localeCompare(right.label));
}

export function districtMatches(actual: string | undefined, requested: string): boolean {
  if (!actual?.trim() || !requested.trim()) return false;
  const actualGroup = aliasGroup(actual);
  const requestedGroup = aliasGroup(requested);
  if (actualGroup || requestedGroup) {
    return Boolean(actualGroup && requestedGroup && actualGroup[0] === requestedGroup[0]);
  }
  return normalizeDistrictValue(actual) === normalizeDistrictValue(requested);
}
