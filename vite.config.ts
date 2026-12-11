import { fileURLToPath, URL } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  // Versão publicada, que vai em cada registro de falha (T-10).
  define: { __VERSAO__: JSON.stringify(process.env.GITHUB_SHA?.slice(0, 7) || 'local') },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs'],
    // Folga para a máquina carregada (vários trabalhos juntos): as asserções de tempo dentro dos testes continuam valendo.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
})
