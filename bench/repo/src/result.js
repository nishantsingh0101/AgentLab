// Helpers for the values every function in this library returns.
export function ok(value) {
  return { ok: true, value }
}

export function fail(error) {
  return { ok: false, error }
}
