/* aplicar-consultas-excel-sat.js — Consultas > Cotizaciones/Proyectos: botón "Descargar Excel" en la ficha.
 * Columnas: CANTIDAD | CLAVE PRODUCTO SAT | CLAVE UNIDAD | DESCRIPCIÓN | VALOR UNITARIO (sin IVA, número plano).
 * Unidad -> clave: PZA/PIEZA=H87, SERV/SERVICIO=E48, LOTE=XLT, BOBINA=XBB, MTS/METRO=LM.
 * Sin clave SAT o con unidad que no está en la lista -> celda vacía en AMARILLO.
 * Solo lo ve/descarga quien tiene el módulo de Cotización (lleva precios).
 * Requiere: aplicar-consultas-cotizaciones.js y aplicar-consultas-cotizaciones-sin-partidas.js ya aplicados.
 * node aplicar-consultas-excel-sat.js [--simular] [carpeta]   luego: pm2 restart orange  +  Ctrl+F5
 * Toca server.js, public/consultas.html y crea generar-cotizacion-sat.py (respaldos *.backup-excelsat-<sello>). */
const fs=require('fs'),path=require('path'),vm=require('vm'),Module=require('module');
const args=process.argv.slice(2),SIM=args.includes('--simular'),base=path.resolve(args.filter(a=>!a.startsWith('--'))[0]||'.');
const MARCA='consultas-excel-sat-v1',errores=[],cambios=[];
function leer(rel){const f=path.join(base,rel);if(!fs.existsSync(f)){errores.push('FALTA '+f);return null;}return{f,rel,s:fs.readFileSync(f,'utf8')};}
function rep(a,v,n,et){const c=a.s.split(v).length-1;if(c!==1){errores.push(a.rel+': "'+et+'" aparece '+c+' veces (debe ser 1)');return;}a.s=a.s.replace(v,()=>n);}

const PY=`#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ORANGE DOMOTICS — Excel de cotización (claves SAT).  python3 generar-cotizacion-sat.py datos.json salida.xlsx"""
import json, sys
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side

UNIDADES = {'PZA': 'H87', 'PZ': 'H87', 'PIEZA': 'H87', 'PIEZAS': 'H87', 'H87': 'H87',
            'SERV': 'E48', 'SERVICIO': 'E48', 'SERVICIOS': 'E48', 'E48': 'E48',
            'LOTE': 'XLT', 'XLT': 'XLT', 'BOBINA': 'XBB', 'XBB': 'XBB',
            'MTS': 'LM', 'MT': 'LM', 'M': 'LM', 'METRO': 'LM', 'METROS': 'LM', 'LM': 'LM'}

d = json.load(open(sys.argv[1], encoding='utf-8'))
wb = Workbook(); ws = wb.active; ws.title = d['id'][:31]
ws['A1'] = ' · '.join([x for x in [d['id'], d.get('cliente', ''), d.get('descripcion', '')] if x])
ws['A1'].font = Font(bold=True, size=12)
lado = Side(style='thin', color='BBBBBB'); borde = Border(top=lado, bottom=lado, left=lado, right=lado)
amarillo = PatternFill('solid', fgColor='FFFF00')
for i, t in enumerate(['CANTIDAD', 'CLAVE PRODUCTO SAT', 'CLAVE UNIDAD', 'DESCRIPCIÓN', 'VALOR UNITARIO'], 1):
    c = ws.cell(3, i, t); c.font = Font(bold=True, color='FFFFFF'); c.fill = PatternFill('solid', fgColor='E8590C')
    c.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True); c.border = borde
r = 4
for p in d['partidas']:
    sat = str(p.get('claveSat') or '').strip()
    uni = UNIDADES.get(str(p.get('unidad') or '').strip().upper().rstrip('.'), '')
    cant = p.get('cantidad') or 0
    vals = [int(cant) if float(cant).is_integer() else cant, sat, uni, p.get('descripcion') or '', p.get('precio') or 0]
    for i, v in enumerate(vals, 1):
        c = ws.cell(r, i, v); c.border = borde
        c.alignment = Alignment(horizontal='center' if i <= 3 else None, vertical='top', wrap_text=(i == 4))
    ws.cell(r, 2).number_format = '@'
    if not sat: ws.cell(r, 2).fill = amarillo
    if not uni: ws.cell(r, 3).fill = amarillo
    r += 1
for col, w in zip('ABCDE', [11, 20, 14, 62, 18]): ws.column_dimensions[col].width = w
ws.freeze_panes = 'A4'
wb.save(sys.argv[2])
`;

const sv=leer('server.js');
if(sv&&!sv.s.includes(MARCA)){
  if(!sv.s.includes('consultas-cotizaciones-v1'))errores.push('server.js: primero aplica aplicar-consultas-cotizaciones.js');
  const API=`/* ${MARCA} */
const DIR_SAT = path.join(__dirname, 'cotizaciones-sat');
api.excelCotizacionConsulta = (token, id) => {
  const u = exigir(token);
  if (!(u.accesos && u.accesos.cotizacion)) throw new Error('Necesitas el permiso de Cotización para bajar precios.');
  const c = db.prepare('SELECT * FROM cotizaciones WHERE id=?').get(String(id || ''));
  if (!c) throw new Error('No encontré la cotización ' + id);
  const partidas = db.prepare('SELECT * FROM cotizacion_partidas WHERE id_cotizacion=? ORDER BY orden').all(c.id).map(p => {
    let sat = String(p.clave_sat || '').trim();
    if (!sat && p.id_material) { const m = db.prepare('SELECT clave_sat FROM materiales WHERE id=?').get(p.id_material); sat = String((m && m.clave_sat) || '').trim(); }
    return { cantidad: Number(p.cantidad) || 0, claveSat: sat, unidad: p.unidad || '', descripcion: p.descripcion || '', precio: Number(p.precio) || 0 };
  });
  if (!partidas.length) throw new Error('La cotización no tiene partidas.');
  fs.mkdirSync(DIR_SAT, { recursive: true });
  const tmp = path.join(DIR_SAT, c.id + '.json'), salida = path.join(DIR_SAT, c.id + ' SAT.xlsx');
  fs.writeFileSync(tmp, JSON.stringify({ id: c.id, cliente: c.cliente || '', descripcion: c.descripcion || '', partidas }));
  try { execFileSync('python3', [path.join(__dirname, 'generar-cotizacion-sat.py'), tmp, salida], { encoding: 'utf8', timeout: 60000 }); }
  catch (e) { throw new Error('No se pudo generar el Excel: ' + String(e.stderr || e.message).slice(-300)); }
  finally { try { fs.unlinkSync(tmp); } catch (e) {} }
  return { url: '/descargar/cotizacion-sat/' + encodeURIComponent(c.id + ' SAT.xlsx') };
};

`;
  rep(sv,"app.get('/descargar/cotizacion/:archivo', (req, res) => {",`/* ${MARCA} */
app.get('/descargar/cotizacion-sat/:archivo', (req, res) => {
  const f = path.join(DIR_SAT, path.basename(req.params.archivo));
  if (!/\\.xlsx$/.test(f) || !fs.existsSync(f)) return res.status(404).send('No encuentro ese archivo. Genéralo de nuevo.');
  res.download(f);
});
\n`+"app.get('/descargar/cotizacion/:archivo', (req, res) => {",'ancla de descarga de cotización');
  rep(sv,'/* ═══════════ ANULACIÓN DE ÓRDENES DE ALMACÉN ═══════════',API+'/* ═══════════ ANULACIÓN DE ÓRDENES DE ALMACÉN ═══════════','ancla del bloque de anulación');
  if(!errores.length){try{new vm.Script(Module.wrap(sv.s));}catch(e){errores.push('server.js quedaría con error de sintaxis: '+e.message);}}
  cambios.push(sv);
}
const ht=leer('public/consultas.html');
if(ht&&!ht.s.includes(MARCA)){
  if(!ht.s.includes('consultas-sin-partidas-v1'))errores.push('consultas.html: primero aplica aplicar-consultas-cotizaciones-sin-partidas.js');
  rep(ht,"  /* consultas-sin-partidas-v1 */\n  $('ficha').innerHTML = h;\n}\n",
`  /* consultas-sin-partidas-v1 */
  if (r.vePrecios) h += '<div class="accionesFicha"><button class="btn sec" id="btnSat" onclick="bajaSat(\\'' + esc(r.id) + '\\')">⬇ Descargar Excel</button></div>'; /* ${MARCA} */
  $('ficha').innerHTML = h;
}
function bajaSat(id){
  var b = $('btnSat'); b.disabled = true; var antes = b.innerHTML; b.textContent = 'Generando…';
  google.script.run.withSuccessHandler(function(r){ b.disabled = false; b.innerHTML = antes; window.location.href = r.url; })
    .withFailureHandler(function(e){ b.disabled = false; b.innerHTML = antes; alert('No se pudo generar: ' + e.message); })
    .excelCotizacionConsulta(TOKEN, id);
}
`,'fin de pintaCot');
  if(!errores.length){const re=/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;let m,i=0;while((m=re.exec(ht.s))){i++;try{new vm.Script(m[1]);}catch(e){errores.push('consultas.html script #'+i+': '+e.message);}}}
  cambios.push(ht);
}
if(errores.length){console.error('ABORTO (no se escribió nada):\n - '+errores.join('\n - '));process.exit(1);}
if(!cambios.length){console.log('Ya estaba aplicado.');process.exit(0);}
if(SIM){console.log('SIMULACIÓN OK. No se escribió nada.');process.exit(0);}
const sello=new Date().toISOString().replace(/\D/g,'').slice(0,12);
cambios.forEach(a=>{fs.copyFileSync(a.f,a.f+'.backup-excelsat-'+sello);fs.writeFileSync(a.f,a.s);});
fs.writeFileSync(path.join(base,'generar-cotizacion-sat.py'),PY);
console.log('APLICADO (server.js, consultas.html, generar-cotizacion-sat.py). Respaldos: *.backup-excelsat-'+sello+'\nAhora: pm2 restart orange   y Ctrl+F5.');
