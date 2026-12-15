/**
 * Word lists for the local filter, ROT13-encoded so the file isn't a wall of
 * slurs to read (decode with: tr 'A-Za-z' 'N-ZA-Mn-za-m'). Not a secret.
 *
 * Entries match whole words, with common endings (s, ed, er, ing, y, ...).
 * A leading or trailing * matches inside longer words too. A space matches
 * any run of spaces or punctuation. Leetspeak, repeated letters, accents and
 * look-alike letters are handled by the matcher, so list plain spellings only.
 *
 * This is a first line of defence: the AI review catches what lists can't
 * (context, harassment without slurs, new spellings).
 */

/** Hate slurs. Messages containing them are blocked and count as a strike. */
export const SLURS = [
  'avttre',
  'avttn',
  'avttnu',
  'avtthu',
  'fnaqavttre',
  'snttbg',
  'snt',
  'snttl',
  'genaal',
  'genaavr',
  'tbbx',
  'fcvp',
  'fcvpx',
  'jrgonpx',
  'xvxr',
  'xlxr',
  'ornare',
  'enturnq',
  'gbjryurnq',
  'wvtnobb',
  'wvttnobb',
  'cbepu zbaxrl',
  'puvaxl',
  'puvat pubat',
  'cnxv',
  'mvccreurnq',
];

/** Vulgar words. They're masked (f***) rather than blocked. */
export const VULGAR = [
  '*shpx*',
  'fuvg',
  'ohyyfuvg',
  'ubefrfuvg',
  'qvcfuvg',
  'fuvgurnq',
  'phag',
  'nffubyr',
  'nefrubyr',
  'qhzonff',
  'wnpxnff',
  'ovgpu',
  'onfgneq',
  'gjng',
  'jnaxre',
  'pbpxfhpxre',
  'qvpxurnq',
  'fyhg',
  'juber',
  'oybjwbo',
  'unaqwbo',
  'wvmm',
  'qvyqb',
  'ergneq',
  'furznyr',
  'qbhpuront',
];
