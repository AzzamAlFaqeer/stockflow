// Helpers for the report routes: whole-day UTC date ranges and CSV rendering.

// "2026-12-01" -> ms since epoch at 00:00:00 UTC, or null for anything that is not a real date.
function parseDay(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const t = Date.parse(v + 'T00:00:00Z');
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== v) return null; // rejects 2026-02-30
  return t;
}

// from/to are YYYY-MM-DD in whole UTC days. Defaults: from the beginning of time to today.
function dayRange(query) {
  const from = query.from === undefined ? '1970-01-01' : query.from;
  const to = query.to === undefined ? new Date().toISOString().slice(0, 10) : query.to;
  const f = parseDay(from);
  const t = parseDay(to);
  if (f === null || t === null) return { error: 'from and to must be dates as YYYY-MM-DD' };
  if (f > t) return { error: 'from must not be after to' };
  return { from: new Date(f), toExclusive: new Date(t + 24 * 60 * 60 * 1000), fromDay: from, toDay: to };
}

// RFC 4180: quote a cell when it holds a comma, quote or line break; double the quotes inside.
function csvCell(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function toCsv(headers, rows) {
  // The BOM lets Excel open the file as UTF-8, so Arabic names survive.
  return '\uFEFF' + [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

const round2 = (n) => Math.round(n * 100) / 100;

module.exports = { parseDay, dayRange, toCsv, round2 };
