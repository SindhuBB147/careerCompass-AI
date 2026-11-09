/**
 * Same slug shape the existing college records use, e.g.
 *   "SDM College of Engineering & Technology" -> "sdm-college-of-engineering-and-technology"
 *   "BLDEA's V.P. Dr. P.G. Halakatti College" -> "bldeas-vp-dr-pg-halakatti-college"
 *   "R.V. College of Engineering"             -> "rv-college-of-engineering"
 */
function slugifyCollegeName(name) {
  return String(name)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’.]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

module.exports = { slugifyCollegeName };
