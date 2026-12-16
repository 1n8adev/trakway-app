// Date maths for plans and recharges on 'YYYY-MM-DD' strings (UTC, no time zone drift).

// + n months; a day that doesn't exist in the target month falls back to its last day (31 Jan + 1 → 28/29 Feb).
function addMonths(date, months) {
  const [y, m, d] = date.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, d));
  if (target.getUTCDate() !== d) target.setUTCDate(0);
  return target.toISOString().slice(0, 10);
}

function addDays(date, days) {
  const target = new Date(Date.parse(date));
  target.setUTCDate(target.getUTCDate() + days);
  return target.toISOString().slice(0, 10);
}

const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);

// 6 → "6 months", 12 → "1 year", 18 → "18 months", 24 → "2 years"
const monthsLabel = (months) => (months % 12 === 0
  ? `${months / 12} year${months === 12 ? '' : 's'}`
  : `${months} month${months === 1 ? '' : 's'}`);

module.exports = { addMonths, addDays, daysBetween, monthsLabel };
