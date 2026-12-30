// Shared by local execution and team planning. Reducing the limit drains existing work.
export function createSlots() {
  const active = new Set();
  let limit = 2;
  return {
    get limit() {
      return limit;
    },
    get used() {
      return active.size;
    },
    setLimit(n) {
      if (!Number.isInteger(n) || n < 1 || n > 4)
        throw Error("并发数必须为 1–4");
      limit = n;
    },
    acquire(id) {
      if (active.size >= limit || active.has(id)) return false;
      active.add(id);
      return true;
    },
    release(id) {
      active.delete(id);
    },
  };
}
