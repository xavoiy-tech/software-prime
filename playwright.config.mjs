// Testes de tela (T-09). Rodam só no CI, contra a versão construída com o Supabase de HOMOLOGAÇÃO.
// Só leitura e navegação: nenhum teste grava dado. Não faz parte do `npm run verify`.
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.mjs',
  timeout: 30_000,
  retries: 1,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:4173', trace: 'retain-on-failure' },
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: false,
  },
})
