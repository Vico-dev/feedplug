// Dates without a timezone are interpreted as UTC; ambiguous localized dates are rejected.
function dateValue(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value)) return NaN;
  const day = value.slice(0, 10);
  const dayTime = Date.parse(day + 'T00:00:00Z');
  if (!Number.isFinite(dayTime) || new Date(dayTime).toISOString().slice(0, 10) !== day) return NaN;
  return Date.parse(value.length === 10 ? value + 'T00:00:00Z' : value);
}
function numericValue(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return NaN;
  if (typeof value === 'string' && !value.trim()) return NaN;
  return Number(value);
}
module.exports = { dateValue, numericValue };
