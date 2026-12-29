// Testes de tela (T-09). Rodam só no CI (job `banco`), contra a versão construída com o banco DESCARTÁVEL do CI (T-187).
// Leitura e navegação; só o da aprovação (T-192) grava, e desfaz no fim. Não faz parte do `npm run verify`.
import { defineConfig } from '@playwright/test'
import { ESPERA } from './e2e/entrar.mjs'

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.mjs',
  // T-144: um login por perfil por execução (global-setup) e as sessões encerradas no fim (global-teardown).
  globalSetup: './e2e/global-setup.mjs',
  globalTeardown: './e2e/global-teardown.mjs',
  // Espera tolerante à lentidão da homologação (T-132): vale para toda conferência, não só para o login.
  timeout: 90_000,
  expect: { timeout: ESPERA },
  retries: 1,
  workers: 1,
  reporter: [['list']],
  // Sem trace, captura de tela nem vídeo: eles guardariam a senha digitada. Só o relatório em texto (list).
  use: { baseURL: 'http://localhost:4173', trace: 'off', screenshot: 'off', video: 'off' },
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: false,
  },
})
