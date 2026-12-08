import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  base: '/app/',
  build: {
    outDir: '../public/app',
    emptyOutDir: true,
  },
  server: {
    proxy: {
      '/api': 'http://localhost:3000',
      '/fotos': 'http://localhost:3000',
      '/pdfs': 'http://localhost:3000',
      '/descargar': 'http://localhost:3000',
    },
  },
})
