#!/usr/bin/env node
/* estado-parches.js — ¿Qué parches están REALMENTE aplicados en el servidor vivo?
   Busca la marca de idempotencia de cada aplicar-*.js dentro de los archivos vivos
   (server.js, db.js, public/*.html, public/gas-shim.js, public/sw.js…).

   Uso:
     node estado-parches.js <carpeta-viva> <carpeta-de-parches> [--json]
   Ejemplos (en la PC de Rodolfo, después de traer-vivo.ps1):
     node herramientas\estado-parches.js _vivo\2026-11-12 _servidor
   En el servidor (si copiaste los parches ahí):
     node estado-parches.js /root/orange-local /root/orange-local/parches

   Solo LEE. No escribe nada. */
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const JSON_OUT = process.argv.includes('--json');
const VIVA = path.resolve(args[0] || '.'), PARCHES = path.resolve(args[1] || '.');
if (!fs.existsSync(path.join(VIVA, 'server.js'))) { console.error('No encuentro server.js en ' + VIVA); process.exit(1); }

/* texto vivo = server.js + db.js + todo public/ (texto) */
let vivo = '';
const leer = f => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return ''; } };
['server.js', 'db.js'].forEach(f => { vivo += '\n' + leer(path.join(VIVA, f)); });
const pub = path.join(VIVA, 'public');
if (fs.existsSync(pub)) fs.readdirSync(pub).forEach(f => { if (/\.(html|js|json|webmanifest)$/i.test(f)) vivo += '\n' + leer(path.join(pub, f)); });

const MARCA_RE = /\b[a-z][a-z0-9]*(?:-[a-z0-9]+)*-v\d+\b/g;
function marcasDe(texto) {
  /* 1) constante MARCA / TAG explícita */
  let m = texto.match(/\b(?:MARCA|TAG|MARCA_[A-Z]+)\s*=\s*['"`]([^'"`]+)['"`]/);
  if (m) return { primarias: [m[1]], origen: 'MARCA' };
  /* 2) cadenas dentro de .includes('…') */
  const inc = [...texto.matchAll(/\.includes\(\s*['"`]([^'"`]{4,80})['"`]\s*\)/g)].map(x => x[1]).filter(s => /-v\d+/.test(s));
  if (inc.length) return { primarias: [...new Set(inc)], origen: 'includes' };
  /* 3) cualquier token tipo tema-vN en el archivo */
  const t = [...new Set((texto.match(MARCA_RE) || []))].filter(s => !/^(node|vm|es|utf|sha|http|v\d+)/.test(s));
  if (t.length) return { primarias: t.slice(0, 3), origen: 'token' };
  return { primarias: [], origen: '' };
}
/* algunos parches incrustan su código en base64: se decodifica para encontrar la marca */
function expande(texto) {
  let extra = '';
  for (const m of texto.matchAll(/Buffer\.from\(\s*'([A-Za-z0-9+\/=]{200,})'/g)) { try { extra += '\n' + Buffer.from(m[1], 'base64').toString('utf8'); } catch (e) { } }
  return texto + extra;
}

const archivos = fs.readdirSync(PARCHES).filter(f => /^aplicar-.*\.js$/.test(f)).sort((a, b) => fs.statSync(path.join(PARCHES, a)).mtimeMs - fs.statSync(path.join(PARCHES, b)).mtimeMs);
const filas = archivos.map(f => {
  const t = expande(leer(path.join(PARCHES, f)));
  const mk = marcasDe(t);
  const hallada = mk.primarias.find(p => vivo.includes(p));
  let estado;
  if (!mk.primarias.length) estado = 'SIN MARCA (no verificable)';
  else if (hallada) estado = 'APLICADO';
  else estado = 'NO ENCONTRADO';
  return { parche: f, marca: mk.primarias.join(' | '), estado, vista: hallada || '' };
});

if (JSON_OUT) { console.log(JSON.stringify(filas, null, 1)); process.exit(0); }
const w = Math.max(...filas.map(f => f.parche.length));
console.log('Carpeta viva: ' + VIVA + '\nParches:      ' + PARCHES + '\n');
filas.forEach(f => console.log((f.estado === 'APLICADO' ? '✅ ' : f.estado === 'NO ENCONTRADO' ? '❌ ' : '❔ ') + f.parche.padEnd(w) + '  ' + f.estado.padEnd(28) + f.marca));
const n = k => filas.filter(f => f.estado === k).length;
console.log('\nAplicados: ' + n('APLICADO') + ' · No encontrados: ' + n('NO ENCONTRADO') + ' · Sin marca: ' + n('SIN MARCA (no verificable)') + ' · Total: ' + filas.length);
console.log("Notas: (1) \"NO ENCONTRADO\" puede ser un parche DESCARTADO, REEMPLAZADO o ABSORBIDO por otro. (2) Un parche REEMPLAZADO puede salir APLICADO si su marca sigue mencionada en comentarios del código nuevo (ej. avisos-v1 dentro de avisos-v2). Contrasta con contexto/04b-tabla-parches.md antes de aplicar nada.");
