// One place to build a college profile link. The /colleges/[collegeId]
// route resolves any of these identifiers server-side (CollegeRepository
// .findById accepts the E001-style code, the slug, or the Mongo id), so we
// use the first one present instead of assuming `slug` exists — colleges
// without a slug used to render links to /colleges/undefined.
export interface CollegeLinkTarget {
  collegeId?: string | null;
  slug?: string | null;
  id?: string | null;
  _id?: string | null;
}

export function collegeHref(college: CollegeLinkTarget | null | undefined): string {
  const key = college?.collegeId || college?.slug || college?.id || college?._id;
  return key ? `/colleges/${encodeURIComponent(key)}` : '/colleges';
}
