export interface CollegeLocationFields {
  id?: string;
  _id?: unknown;
  city?: string | null;
  district?: string | null;
  address?: string | null;
  contact?: { address?: string | null; googleMapQuery?: string | null } | null;
}

export interface CollegeLocationSuggestion {
  value: string;
  aliases: string[];
  collegeCount: number;
}

// These are established alternate spellings requested for the existing
// Karnataka records. All other locations are discovered from stored records.
const VERIFIED_LOCATION_GROUPS = [
  ['Bengaluru', 'Bangalore'],
  ['Bagalkot', 'Bagalkote'],
  ['Hubballi', 'Hubli'],
  ['Mysuru', 'Mysore'],
  ['Mangaluru', 'Mangalore'],
  ['Shivamogga', 'Shimoga'],
  ['Belagavi', 'Belgaum'],
  ['Ballari', 'Bellary'],
  ['Vijayapura', 'Bijapur'],
  ['Tumakuru', 'Tumkur'],
  ['Kalaburagi', 'Gulbarga'],
  ['Chikkamagaluru', 'Chikmagalur'],
] as const;

export function normalizeLocation(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function locationGroup(value: string): readonly string[] | undefined {
  const normalized = normalizeLocation(value);
  return VERIFIED_LOCATION_GROUPS.find(group => group.some(alias => normalizeLocation(alias) === normalized));
}

export function locationAliases(value: string): string[] {
  return [...(locationGroup(value) ?? [value.trim()])];
}

export function canonicalLocation(value: string): string {
  const group = locationGroup(value);
  return group?.[0] ?? value.trim().replace(/\s+/g, ' ');
}

function locationValues(fields: CollegeLocationFields): string[] {
  return [fields.city, fields.district, fields.address, fields.contact?.address, fields.contact?.googleMapQuery]
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0);
}

function containsLocationPhrase(haystack: string, needle: string): boolean {
  return ` ${haystack} `.includes(` ${needle} `);
}

/** Exact city/district/address phrase matching, with verified spelling aliases and safe prefixes for autocomplete typing. */
export function locationMatches(fields: CollegeLocationFields, requested: string): boolean {
  const query = normalizeLocation(requested);
  if (!query) return true;

  const queryGroup = locationGroup(requested);
  const aliasesForPartial = VERIFIED_LOCATION_GROUPS.filter(group =>
    group.some(alias => normalizeLocation(alias).startsWith(query)),
  );
  const needles = new Set<string>([query]);
  for (const alias of queryGroup ?? []) needles.add(normalizeLocation(alias));
  for (const group of aliasesForPartial) for (const alias of group) needles.add(normalizeLocation(alias));

  return locationValues(fields).some(value => {
    const normalized = normalizeLocation(value);
    return [...needles].some(needle => containsLocationPhrase(normalized, needle) ||
      (query.length >= 3 && normalized.split(' ').some(token => token.startsWith(needle))));
  });
}

/** Build deduplicated suggestions from actual college city/district values. */
export function buildCollegeLocationSuggestions(records: CollegeLocationFields[]): CollegeLocationSuggestion[] {
  const groups = new Map<string, { value: string; aliases: Set<string>; collegeIds: Set<string> }>();
  records.forEach((record, index) => {
    const collegeId = String(record.id ?? record._id ?? `record-${index}`);
    const actualValues = [record.city, record.district]
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0);
    for (const actual of actualValues) {
      const canonical = canonicalLocation(actual);
      const key = normalizeLocation(canonical);
      const entry = groups.get(key) ?? { value: canonical, aliases: new Set<string>(), collegeIds: new Set<string>() };
      entry.aliases.add(actual.trim());
      locationAliases(actual).forEach(alias => entry.aliases.add(alias));
      entry.collegeIds.add(collegeId);
      groups.set(key, entry);
    }
  });
  return [...groups.values()]
    .map(entry => ({ value: entry.value, aliases: [...entry.aliases].sort(), collegeCount: entry.collegeIds.size }))
    .sort((a, b) => a.value.localeCompare(b.value));
}
