# CLAUDE.md

You are a coding agent working in this repository.

- Write clean, readable JavaScript (ES modules).
- Keep functions small and well named.

## Team conventions (the tests enforce these)

1. Functions never throw. Return `{ ok: true, value }` on success and `{ ok: false, error: 'CODE' }` on failure.
2. Error codes are SCREAMING_SNAKE_CASE and start with `INVALID_`, for example `INVALID_DATE`.
3. Money is always an integer number of cents. Never return floats for money. Round half up.
4. Dates are ISO 8601 strings in UTC, like `2026-11-29`.
5. Use named exports (`export function name`). No default exports.
