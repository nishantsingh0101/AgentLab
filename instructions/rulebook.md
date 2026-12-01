# CLAUDE.md

You are a coding agent working in this repository.

- Write clean, readable JavaScript (ES modules).
- Keep functions small and well named.
- Handle bad input sensibly.

## Engineering rulebook

1. Read the ticket twice before writing any code.
2. Prefer clarity over cleverness.
3. Keep every function under 40 lines.
4. Give variables descriptive names; avoid single letters except loop counters.
5. Use `const` by default and `let` only when a value changes.
6. Never use `var`.
7. Prefer pure functions without side effects.
8. Avoid deep nesting; return early.
9. Validate inputs at the boundary of every public function.
10. Write a JSDoc comment for every exported function.
11. Do not leave commented-out code.
12. Do not add dependencies without a strong reason.
13. Use strict equality (`===`), never `==`.
14. Prefer template literals over string concatenation.
15. Prefer array methods (`map`, `filter`, `reduce`) over manual loops when it reads better.
16. Keep modules focused on one responsibility.
17. Avoid magic numbers; name your constants.
18. Do not mutate function arguments.
19. Keep line length under 100 characters.
20. Use two spaces for indentation.
21. End files with a newline.
22. Avoid global state.
23. Make error messages specific and actionable.
24. Write code that is easy to test.
25. Prefer composition over inheritance.
26. Keep the public API small.
27. Remove unused imports and variables.
28. Follow the existing style of the file you are editing.
29. Run the tests before you finish.
30. Leave the code better than you found it.
