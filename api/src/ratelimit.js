// Fixed-window counter in memory. Fine for one API process; behind several instances use a shared store.
function createLimiter({ max, windowMs, now = Date.now }) {
  const hits = new Map();
  const prune = () => { const t = now(); for (const [k, v] of hits) if (v.reset <= t) hits.delete(k); };
  return {
    // Counts one hit; returns true when the key is over the limit.
    hit(key) {
      if (hits.size > 10000) prune();
      const t = now();
      const e = hits.get(key);
      if (!e || e.reset <= t) { hits.set(key, { n: 1, reset: t + windowMs }); return false; }
      e.n += 1;
      return e.n > max;
    },
    // True once the budget is used up: with max 5, the 5th hit still counts, and the next attempt is refused.
    isBlocked(key) { const e = hits.get(key); return !!e && e.reset > now() && e.n >= max; },
    reset(key) { hits.delete(key); },
  };
}
module.exports = { createLimiter };
