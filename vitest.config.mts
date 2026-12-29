import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

const at = (path: string): string => resolve(import.meta.dirname, path)

const alias = {
  '@shared': at('packages/shared/src'),
  '@ui': at('packages/ui/src'),
  '@renderer': at('apps/desktop/src/renderer/src')
}

// Coverage instrumentation makes the code several times slower: timing tests turn themselves off with it.
const coverage = process.argv.some((arg) => arg.startsWith('--coverage'))

export default defineConfig({
  test: {
    // The tests check the pt-BR texts: the "system language" cannot depend on the machine.
    env: { WALPH_LOCALE: 'pt-BR', ...(coverage ? { WALPH_COVERAGE: '1' } : {}) },
    restoreMocks: true,
    unstubGlobals: true,
    unstubEnvs: true,
    // Thresholds = coverage measured on macOS rounded down, minus 1 point (CI measures on Linux, which skips the
    // darwin-only tests); they only go up. `packages/shared/src/*.ts` leaves out the i18n catalogs.
    coverage: {
      provider: 'v8',
      include: ['apps/*/src/**/*.{ts,tsx}', 'packages/*/src/**/*.{ts,tsx}'],
      exclude: ['**/*.test.{ts,tsx}', '**/fixtures/**', '**/*.d.ts'],
      reporter: ['text-summary', 'html', 'lcov'],
      reportsDirectory: 'coverage',
      thresholds: {
        lines: 69,
        statements: 67,
        branches: 64,
        functions: 56,
        'apps/desktop/src/main/**': { lines: 83, statements: 81, branches: 78, functions: 77 },
        'apps/desktop/src/main/claude/**': { lines: 90, statements: 88, branches: 84, functions: 86 },
        'apps/desktop/src/main/lsp/**': { lines: 93, statements: 89, branches: 84, functions: 90 },
        'packages/shared/src/*.ts': { lines: 91, statements: 90, branches: 93, functions: 74 },
        'apps/desktop/src/renderer/**': { lines: 57, statements: 55, branches: 48, functions: 49 },
        'apps/desktop/src/renderer/src/lib/**': { lines: 95, statements: 94, branches: 88, functions: 93 },
        'apps/desktop/src/main/remote/**': { lines: 94, statements: 91, branches: 84, functions: 90 },
        'packages/ui/**': { lines: 81, statements: 81, branches: 73, functions: 75 },
        'apps/api/**': { lines: 93, statements: 90, branches: 82, functions: 92 },
        'apps/web/**': { lines: 67, statements: 65, branches: 62, functions: 60 }
      }
    },
    projects: [
      {
        resolve: { alias },
        test: {
          name: 'shared',
          environment: 'node',
          include: ['packages/shared/src/**/*.test.ts']
        }
      },
      {
        test: {
          name: 'scripts',
          environment: 'node',
          include: ['scripts/**/*.test.mjs']
        }
      },
      {
        resolve: { alias },
        test: {
          name: 'ui',
          pool: 'vmThreads',
          environment: 'jsdom',
          include: ['packages/ui/src/**/*.test.{ts,tsx}'],
          setupFiles: ['packages/ui/src/test/setup.ts']
        }
      },
      {
        resolve: { alias },
        test: {
          name: 'api',
          environment: 'node',
          include: ['apps/api/src/**/*.test.ts']
        }
      },
      {
        resolve: { alias },
        test: {
          name: 'web',
          pool: 'vmThreads',
          environment: 'jsdom',
          include: ['apps/web/src/**/*.test.{ts,tsx}'],
          setupFiles: ['packages/ui/src/test/setup.ts']
        }
      },
      {
        resolve: { alias },
        test: {
          name: 'desktop-node',
          environment: 'node',
          include: ['apps/desktop/src/main/**/*.test.ts', 'apps/desktop/src/preload/**/*.test.ts']
        }
      },
      {
        resolve: { alias },
        test: {
          name: 'desktop-renderer',
          pool: 'vmThreads',
          environment: 'jsdom',
          include: ['apps/desktop/src/renderer/**/*.test.{ts,tsx}'],
          setupFiles: ['apps/desktop/src/renderer/src/test/setup.ts'],
          // Without this Vitest replaces all CSS with empty, even with `?raw` (themes.test.ts reads the tokens).
          css: { include: [/styles\/tokens\.css/] }
        }
      }
    ]
  }
})
