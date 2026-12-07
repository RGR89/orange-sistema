/* aplicar-cotizacion-nombre-archivo.js
 * Al descargar la cotización (Excel o PDF) el archivo se llama:
 *     COT-0060 NOMBRE DEL CLIENTE Descripción del servicio o proyecto.xlsx   (o .pdf)
 * Antes se bajaba solo como COT-0060.xlsx. Se quitan caracteres que Windows no permite y la descripción se corta a 70 letras.
 * Toca: server.js (solo la ruta de descarga).   Uso: node aplicar-cotizacion-nombre-archivo.js [carpeta-del-servidor]
 * Idempotente. Si el fragmento no aparece exactamente una vez, ABORTA sin escribir. Respaldo .backup-cotnombre-<sello>.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const base = path.resolve(process.argv[2] || '.');
const sello = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
const ruta = path.join(base, 'server.js');
if (!fs.existsSync(ruta)) { console.error('FALTA ' + ruta); process.exit(1); }
let t = fs.readFileSync(ruta, 'utf8');
if (t.includes('aplicar-cotizacion-nombre-archivo')) { console.log('Ya aplicado.'); process.exit(0); }
const A = "  if (!fs.existsSync(f)) return res.status(404).send('No encuentro ese archivo. Genéralo de nuevo.');\n  res.download(f);";
const n = t.split(A).length - 1;
if (n !== 1) { console.error('ABORTO (no se escribió nada): en server.js el fragmento aparece ' + n + ' veces (debe ser 1):\n    ' + A.replace(/\n/g, '\n    ')); process.exit(1); }
const B = `  if (!fs.existsSync(f)) return res.status(404).send('No encuentro ese archivo. Genéralo de nuevo.');
  /* aplicar-cotizacion-nombre-archivo: COT-0060 CLIENTE Descripción.ext */
  let nombreDescarga = path.basename(f);
  try {
    const ext = path.extname(f), id = path.basename(f, ext);
    const c = db.prepare('SELECT c.cliente AS cli, c.descripcion AS des, k.nombre AS nom FROM cotizaciones c LEFT JOIN clientes k ON k.id=c.id_cliente WHERE c.id=?').get(id);
    if (c) {
      const limpia = s => String(s || '').replace(/[\\\\/:*?"<>|\\u0000-\\u001f]/g, ' ').replace(/\\s+/g, ' ').trim();
      const partes = [id, limpia(c.cli || c.nom), limpia(c.des).slice(0, 70).trim()].filter(Boolean);
      nombreDescarga = partes.join(' ').replace(/[. ]+$/, '') + ext;
    }
  } catch (e) { /* si algo falla se baja con el nombre de siempre */ }
  res.download(f, nombreDescarga);`;
const nuevo = t.replace(A, () => B);
try { new vm.Script(nuevo, { filename: 'server.js' }); } catch (e) { console.error('ABORTO: error de sintaxis: ' + e.message); process.exit(1); }
fs.copyFileSync(ruta, ruta + '.backup-cotnombre-' + sello);
fs.writeFileSync(ruta, nuevo);
console.log('OK server.js (respaldo .backup-cotnombre-' + sello + ')\nReinicia: pm2 restart orange');
