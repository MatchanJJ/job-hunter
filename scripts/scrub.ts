const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// PH mobiles (09xx / +63 9xx, optional space or dash groups) or any "+<country> ..." number.
// Anchored so dates, prices and job ids (no 09xx prefix, no leading +) cannot match.
const PHONE =
  /(?<![\w/.+-])(?:(?:\+?63[ -]?9\d{2}|09\d{2})[ -]?\d{3}[ -]?\d{4}|\+\d{1,3}[ ().-]\d[ ().\d-]{7,}\d)(?!\d)/g;

export function scrub(html: string, stats = { emails: 0, phones: 0 }): string {
  return html
    .replace(EMAIL, () => {
      stats.emails++;
      return 'redacted@example.com';
    })
    .replace(PHONE, () => {
      stats.phones++;
      return '<redacted:phone>';
    });
}
