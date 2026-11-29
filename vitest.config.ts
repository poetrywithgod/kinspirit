import { defineConfig } from 'vitest/config'

// Plain tests of the app's logic (no browser needed): run with `npm test`.
// Only 2 test files run at the same time: on an older laptop, starting 10 at once makes some of them time out.
export default defineConfig({
  test: { include: ['tests/**/*.test.ts'], environment: 'node', maxWorkers: 2 },
})
