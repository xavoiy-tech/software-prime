import { defineConfig } from 'vitest/config'

// Teste de permissões contra o banco descartável do CI (T-04; T-187). Fica fora do `vite.config.ts` de propósito:
// precisa de rede e de senha, então nunca roda no `npm run verify`.
export default defineConfig({
  test: {
    include: ['scripts/rls/**/*.rls.mjs'],
    testTimeout: 60000,
    hookTimeout: 60000,
    fileParallelism: false,
  },
})
