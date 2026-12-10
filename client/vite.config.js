import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/* levantamientos-sembrado-v1: PDF.js necesita sus cMaps, fuentes estándar, wasm e ICC servidos como archivos.
   Se copian de node_modules/pdfjs-dist a public/app/pdfjs al compilar (y se sirven igual con npm run dev). */
const DIR = path.dirname(fileURLToPath(import.meta.url))
const PDFJS = path.join(DIR, 'node_modules', 'pdfjs-dist')
const PDFJS_DIRS = ['cmaps', 'standard_fonts', 'wasm', 'iccs']
function pdfjsRecursos() {
  let salida = ''
  return {
    name: 'pdfjs-recursos',
    configResolved(c) { salida = path.resolve(c.root, c.build.outDir) },
    configureServer(server) {
      server.middlewares.use('/app/pdfjs/', (req, res, next) => {
        const rel = decodeURIComponent((req.url || '').split('?')[0]).replace(/^\/+/, '')
        const f = path.join(PDFJS, rel)
        if (!f.startsWith(PDFJS) || !PDFJS_DIRS.includes(rel.split('/')[0]) || !fs.existsSync(f)) return next()
        fs.createReadStream(f).pipe(res)
      })
    },
    closeBundle() {
      for (const d of PDFJS_DIRS) fs.cpSync(path.join(PDFJS, d), path.join(salida, 'pdfjs', d), { recursive: true })
    },
  }
}

export default defineConfig({
  plugins: [react(), pdfjsRecursos()],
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
