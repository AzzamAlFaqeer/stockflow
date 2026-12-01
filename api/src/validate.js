// Small input checks. Return an error string or null.
// Limits keep values inside the SQL Server column types (DECIMAL(10,2), INT) so bad input gives a 400, not a 500.
const MAX_PRICE = 99999999.99;
const MAX_QTY = 1000000000;
function validateProduct(b) {
  if (!b || typeof b !== 'object') return 'body must be a JSON object';
  if (typeof b.sku !== 'string' || !/^[A-Za-z0-9_-]{2,40}$/.test(b.sku)) return 'sku must be 2-40 letters, digits, - or _';
  if (typeof b.name !== 'string' || b.name.trim().length < 2 || b.name.length > 120) return 'name must be 2-120 characters';
  if (typeof b.price !== 'number' || !(b.price >= 0) || b.price > MAX_PRICE) return 'price must be a number from 0 to 99999999.99';
  if (b.quantity !== undefined && (!Number.isInteger(b.quantity) || b.quantity < 0 || b.quantity > MAX_QTY)) return 'quantity must be an integer from 0 to 1000000000';
  const extra = validateProductExtras(b);
  if (extra) return extra;
  return null;
}
const MAX_REORDER = 1000000;
function validateProductExtras(b) {
  if (b.reorderLevel !== undefined && (!Number.isInteger(b.reorderLevel) || b.reorderLevel < 0 || b.reorderLevel > MAX_REORDER)) return 'reorderLevel must be an integer from 0 to 1000000';
  if (b.categoryId !== undefined && b.categoryId !== null && (!Number.isInteger(b.categoryId) || b.categoryId <= 0)) return 'categoryId must be a positive integer or null';
  return null;
}
function validateProductUpdate(b) {
  if (!b || typeof b !== 'object') return 'body must be a JSON object';
  const keys = ['name', 'price', 'reorderLevel', 'categoryId'];
  if (!keys.some((k) => b[k] !== undefined)) return 'send at least one of name, price, reorderLevel, categoryId';
  if (b.name !== undefined && (typeof b.name !== 'string' || b.name.trim().length < 2 || b.name.length > 120)) return 'name must be 2-120 characters';
  if (b.price !== undefined && (typeof b.price !== 'number' || !(b.price >= 0) || b.price > MAX_PRICE)) return 'price must be a number from 0 to 99999999.99';
  return validateProductExtras(b);
}
function validateCategory(b) {
  if (!b || typeof b.name !== 'string' || b.name.trim().length < 2 || b.name.trim().length > 60) return 'name must be 2-60 characters';
  return null;
}
const MOVEMENT_TYPES = ['receive', 'issue', 'adjust', 'count'];
// receive adds stock, issue removes it, adjust and count can go either way but must say why.
function validateDelta(b) {
  if (!b || !Number.isInteger(b.delta) || b.delta === 0 || Math.abs(b.delta) > MAX_QTY) return 'delta must be a non-zero integer, at most 1000000000 in size';
  if (b.reason !== undefined && (typeof b.reason !== 'string' || b.reason.length > 200)) return 'reason must be text up to 200 characters';
  if (b.type !== undefined && !MOVEMENT_TYPES.includes(b.type)) return `type must be one of ${MOVEMENT_TYPES.join(', ')}`;
  const type = b.type ?? (b.delta > 0 ? 'receive' : 'issue');
  if (type === 'receive' && b.delta < 0) return 'a receive must have a positive delta';
  if (type === 'issue' && b.delta > 0) return 'an issue must have a negative delta';
  if ((type === 'adjust' || type === 'count') && !(typeof b.reason === 'string' && b.reason.trim())) return `a ${type} needs a reason`;
  return null;
}
module.exports = { validateProduct, validateDelta };
const { ROLES } = require('./auth');
function validateNewPassword(pw) {
  return typeof pw === 'string' && pw.length >= 10 && pw.length <= 200 ? null : 'password must be 10-200 characters';
}
function validateNewUser(b) {
  if (!b || typeof b !== 'object') return 'body must be a JSON object';
  if (typeof b.username !== 'string' || !/^[A-Za-z0-9_.-]{3,40}$/.test(b.username)) return 'username must be 3-40 letters, digits, . - or _';
  const pwErr = validateNewPassword(b.password);
  if (pwErr) return pwErr;
  if (!ROLES.includes(b.role)) return `role must be one of ${ROLES.join(', ')}`;
  return null;
}
function validateUserUpdate(b) {
  if (!b || typeof b !== 'object') return 'body must be a JSON object';
  if (b.role === undefined && b.isActive === undefined) return 'send role and/or isActive';
  if (b.role !== undefined && !ROLES.includes(b.role)) return `role must be one of ${ROLES.join(', ')}`;
  if (b.isActive !== undefined && typeof b.isActive !== 'boolean') return 'isActive must be true or false';
  return null;
}
module.exports.validateNewUser = validateNewUser;
module.exports.validateUserUpdate = validateUserUpdate;
module.exports.validateProductUpdate = validateProductUpdate;
module.exports.validateCategory = validateCategory;
module.exports.MOVEMENT_TYPES = MOVEMENT_TYPES;
module.exports.validateNewPassword = validateNewPassword;
