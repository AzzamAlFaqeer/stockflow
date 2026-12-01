// Small input checks. Return an error string or null.
function validateProduct(b) {
  if (!b || typeof b !== 'object') return 'body must be a JSON object';
  if (typeof b.sku !== 'string' || !/^[A-Za-z0-9_-]{2,40}$/.test(b.sku)) return 'sku must be 2-40 letters, digits, - or _';
  if (typeof b.name !== 'string' || b.name.trim().length < 2 || b.name.length > 120) return 'name must be 2-120 characters';
  if (typeof b.price !== 'number' || !(b.price >= 0)) return 'price must be a number >= 0';
  if (b.quantity !== undefined && (!Number.isInteger(b.quantity) || b.quantity < 0)) return 'quantity must be an integer >= 0';
  return null;
}
function validateDelta(b) {
  if (!b || !Number.isInteger(b.delta) || b.delta === 0) return 'delta must be a non-zero integer';
  if (b.reason !== undefined && (typeof b.reason !== 'string' || b.reason.length > 200)) return 'reason must be text up to 200 characters';
  return null;
}
module.exports = { validateProduct, validateDelta };
