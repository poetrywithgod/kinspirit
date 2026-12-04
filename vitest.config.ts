import { defineConfig } from 'vitest/config'

// Plain tests of the app's logic (no browser needed): run with `npm test`.
// Threads start much faster than separate processes on Windows (virus scanners slow every new process
// down), and only 2 files run at the same time so an older laptop is not overloaded.
export default defineConfig({
  test: { include: ['tests/**/*.test.ts'], environment: 'node', pool: 'threads', maxWorkers: 2 },
})
