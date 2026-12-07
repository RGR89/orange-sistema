/* Restituye el botón DEVOLUCIÓN en Almacén: lo que sobró de una salida u obra
 * regresa al almacén como entrada tipo DEVOLUCION, ligada al cliente y/o al proyecto.
 *
 * Edita IN SITU los archivos que ya están en el servidor (no los reemplaza).
 * Es idempotente y, si una pieza no se encuentra o aparece más de una vez,
 * NO escribe nada.
 *
 *   node aplicar-devolucion.js [carpeta-del-servidor]   (por defecto: .)
 */
const fs = require('fs'), path = require('path');
const base = path.resolve(process.argv[2] || '.');

const FN_SERVIDOR = String.raw`/* ===================== DEVOLUCIÓN AL ALMACÉN =====================
 * Lo que sobró de una salida u obra REGRESA al almacén como una entrada de
 * tipo DEVOLUCION, ligada al cliente y/o al proyecto de donde vuelve.
 *  - Suma al stock (es una entrada), pero NO es una compra: no lleva costo, no
 *    toca el costo vigente del catálogo y no cuenta en el comparativo de compras.
 *  - Solo se puede devolver lo que salió: salido - ya devuelto de ese
 *    proyecto (o cliente, si no hay proyecto). */
api.registrarOrdenDevolucion = (token, orden) => {
  exigir(token);
  if (!orden || !orden.lineas || !orden.lineas.length) throw new Error('La orden no tiene materiales.');

  const lineas = orden.lineas.map(l => ({
    idMaterial: l.idMaterial, cantidad: Number(l.cantidad), unidad: l.unidad,
    idCliente: l.idCliente || '', idProyecto: orden.idProyecto || l.idProyecto || '',
    notas: l.notas || ''
  }));
  lineas.forEach(l => {
    if (!(l.cantidad > 0)) throw new Error('La cantidad a devolver debe ser mayor a cero.');
    if (!l.idCliente && !l.idProyecto) throw new Error('Cada devolución debe ir ligada a un cliente o a un proyecto.');
  });

  const sumaSalidas = (idMat, col, val) => db.prepare(
    'SELECT COALESCE(SUM(cantidad),0) s FROM salidas WHERE id_material=? AND ' + col + '=? AND COALESCE(anulada,0)=0').get(idMat, val).s;
  const sumaDevueltas = (idMat, col, val) => db.prepare(
    "SELECT COALESCE(SUM(cantidad),0) s FROM entradas WHERE id_material=? AND tipo_entrada='DEVOLUCION' AND " + col + '=? AND COALESCE(anulada,0)=0').get(idMat, val).s;

  /* Se agrupa por material y destino: dos renglones del mismo material al mismo
     proyecto se validan juntos, no cada uno por su lado. */
  const pedido = {};
  lineas.forEach(l => {
    const clave = l.idMaterial + '|' + (l.idProyecto ? 'p:' + l.idProyecto : 'c:' + l.idCliente);
    if (!pedido[clave]) pedido[clave] = { l, total: 0 };
    pedido[clave].total += l.cantidad;
  });
  Object.keys(pedido).forEach(k => {
    const l = pedido[k].l, total = pedido[k].total;
    let col = l.idProyecto ? 'id_proyecto' : 'id_cliente';
    let val = l.idProyecto || l.idCliente;
    let salido = sumaSalidas(l.idMaterial, col, val);
    /* Salidas viejas que se capturaron solo con cliente: si el proyecto no
       tiene ninguna, se revisa contra el cliente en vez de bloquear. */
    if (col === 'id_proyecto' && salido === 0 && l.idCliente) { col = 'id_cliente'; val = l.idCliente; salido = sumaSalidas(l.idMaterial, col, val); }
    const devuelto = sumaDevueltas(l.idMaterial, col, val);
    const enSitio = redondea(salido - devuelto, 2);
    if (total > enSitio) {
      const nom = (db.prepare('SELECT nombre FROM materiales WHERE id=?').get(l.idMaterial) || {}).nombre || l.idMaterial;
      throw new Error('No se puede devolver ' + total + ' de ' + nom + ': de ese ' + (col === 'id_proyecto' ? 'proyecto' : 'cliente') +
                      ' solo hay ' + enSitio + ' en sitio (salió ' + salido + ', ya devuelto ' + devuelto + ').');
    }
  });

  const idOrden = siguienteId('ordenDevolucion');
  const ins = db.prepare('INSERT INTO entradas(id,fecha,id_material,descripcion,cantidad,unidad,id_orden,id_cliente,id_proveedor,registro,notas,tipo_entrada,costo,id_proyecto) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const tx = db.transaction(() => {
    lineas.forEach((l, i) => {
      const desc = (db.prepare('SELECT nombre FROM materiales WHERE id=?').get(l.idMaterial) || {}).nombre || '';
      ins.run(idOrden + '-' + (i + 1), hoy(), l.idMaterial, desc, l.cantidad, l.unidad, idOrden,
              l.idCliente, '', orden.registro || '', l.notas, 'DEVOLUCION', null, l.idProyecto);
    });
  });
  tx();
  return { idOrden, renglones: lineas.length };
};

`;

const CAMBIOS = {
  'db.js': [
    ["  ordenSalida:  { tabla: 'salidas',             col: 'id_orden', prefijo: 'OS-',  ancho: 4 },\n",
     "  ordenSalida:  { tabla: 'salidas',             col: 'id_orden', prefijo: 'OS-',  ancho: 4 },\n  ordenDevolucion: { tabla: 'entradas',         col: 'id_orden', prefijo: 'DEV-', ancho: 4 },\n"]
  ],
  'server.js': [
    // la función nueva, antes del bloque de INVENTARIO
    ["/* ===================== INVENTARIO =====================\n",
     FN_SERVIDOR + "/* ===================== INVENTARIO =====================\n"],
    // una devolución NO es una compra: fuera de los cuatro cálculos de lo comprado
    ["                        FROM entradas WHERE id_proyecto=?`).get(idProyecto);",
     "                        FROM entradas WHERE id_proyecto=? AND COALESCE(tipo_entrada,'')<>'DEVOLUCION'`).get(idProyecto);"],
    ["    FROM entradas WHERE id_proyecto=? GROUP BY id_material`).all(idProyecto);\n\n  const mapa = new Map();",
     "    FROM entradas WHERE id_proyecto=? AND COALESCE(tipo_entrada,'')<>'DEVOLUCION' GROUP BY id_material`).all(idProyecto);\n\n  const mapa = new Map();"],
    ["    'SELECT COALESCE(SUM(cantidad),0) c FROM entradas WHERE id_proyecto=? AND id_material=?')",
     "    'SELECT COALESCE(SUM(cantidad),0) c FROM entradas WHERE id_proyecto=? AND id_material=? AND COALESCE(tipo_entrada,\\'\\')<>\\'DEVOLUCION\\'')"],
    ["                               FROM entradas WHERE id_proyecto=? GROUP BY id_material`).all(idProyecto);",
     "                               FROM entradas WHERE id_proyecto=? AND COALESCE(tipo_entrada,'')<>'DEVOLUCION' GROUP BY id_material`).all(idProyecto);"],
    // Consultas: la devolución no tiene proveedor
    ["if (esE) f.proveedor = prov[r.id_proveedor] || r.id_proveedor; else f.proyecto = r.proyecto;",
     "if (esE) f.proveedor = r.tipo_entrada === 'DEVOLUCION' ? 'Devolución' : (prov[r.id_proveedor] || r.id_proveedor); else f.proyecto = r.proyecto;"],
    ["    contraparte: esE ? (prov[p.id_proveedor] || p.id_proveedor || '')\n                     : (cli[p.id_cliente] || p.id_cliente || ''),\n    etiquetaContraparte: esE ? 'Proveedor' : 'Cliente',",
     "    contraparte: (esE && p.tipo_entrada !== 'DEVOLUCION') ? (prov[p.id_proveedor] || p.id_proveedor || '')\n                     : (cli[p.id_cliente] || p.id_cliente || ''),\n    etiquetaContraparte: (esE && p.tipo_entrada !== 'DEVOLUCION') ? 'Proveedor' : (esE ? 'Cliente que devuelve' : 'Cliente'),\n    esDevolucion: esE && p.tipo_entrada === 'DEVOLUCION',"]
  ],
  'public/almacen.html': [
    ["  .seg button.on-sal{background:var(--azul-d);color:#fff}\n",
     "  .seg button.on-sal{background:var(--azul-d);color:#fff}\n  .seg button.on-dev{background:var(--verde);color:#fff}\n"],
    ['          <button id="mSal" onclick="setModo(\'salida\')">&#11014; Salida</button>\n',
     '          <button id="mSal" onclick="setModo(\'salida\')">&#11014; Salida</button>\n          <button id="mDev" onclick="setModo(\'devolucion\')">&#8617; Devoluci&oacute;n</button>\n'],
    ["  $('mSal').className = (m === 'salida') ? 'on-sal' : '';\n",
     "  $('mSal').className = (m === 'salida') ? 'on-sal' : '';\n  $('mDev').className = (m === 'devolucion') ? 'on-dev' : '';\n"],
    ["  $('thTercero').textContent = (m === 'entrada') ? 'Proveedor' : 'Proyecto del renglón';",
     "  $('thTercero').textContent = (m === 'entrada') ? 'Proveedor' : (m === 'devolucion' ? 'Motivo (opcional)' : 'Proyecto del renglón');"],
    ["  b.className = 'btn2 ' + (m === 'entrada' ? 'pri' : 'sal');\n  b.textContent = (m === 'entrada') ? 'Registrar orden de entrada' : 'Registrar orden de salida';\n  $('bajada').textContent = (m === 'entrada') ? 'Nueva orden de entrada' : 'Nueva orden de salida';",
     "  b.className = 'btn2 ' + (m === 'entrada' ? 'pri' : (m === 'devolucion' ? 'verde' : 'sal'));\n  b.textContent = (m === 'entrada') ? 'Registrar orden de entrada' : (m === 'devolucion' ? 'Registrar devolución' : 'Registrar orden de salida');\n  $('bajada').textContent = (m === 'entrada') ? 'Nueva orden de entrada' : (m === 'devolucion' ? 'Devolución al almacén (lo que sobró de una obra)' : 'Nueva orden de salida');"],
    ["      : '<input type=\"text\" value=\"' + esc(l.proyecto) + '\" placeholder=\"opcional\" onchange=\"setL(' + i + ',\\'proyecto\\',this.value)\">';",
     "      : (modo === 'devolucion'\n          ? '<input type=\"text\" value=\"' + esc(l.notas || '') + '\" placeholder=\"motivo\" onchange=\"setL(' + i + ',\\'notas\\',this.value)\">'\n          : '<input type=\"text\" value=\"' + esc(l.proyecto) + '\" placeholder=\"opcional\" onchange=\"setL(' + i + ',\\'proyecto\\',this.value)\">');"],
    ["      else o.proyecto = l.proyecto || '';\n      return o;",
     "      else if (modo === 'devolucion') o.notas = l.notas || '';\n      else o.proyecto = l.proyecto || '';\n      return o;"],
    ["  var fn = (modo === 'entrada') ? 'registrarOrdenEntrada' : 'registrarOrdenSalida';",
     "  var fn = (modo === 'entrada') ? 'registrarOrdenEntrada' : (modo === 'devolucion' ? 'registrarOrdenDevolucion' : 'registrarOrdenSalida');"],
    ["  $('doneTtl').textContent = (modo === 'entrada') ? 'Orden de entrada registrada' : 'Orden de salida registrada';",
     "  $('doneTtl').textContent = (modo === 'entrada') ? 'Orden de entrada registrada' : (modo === 'devolucion' ? 'Devolución registrada' : 'Orden de salida registrada');"]
  ]
};

const cuenta = (t, s) => t.split(s).length - 1;
const plan = [];
for (const [rel, pares] of Object.entries(CAMBIOS)) {
  const ruta = path.join(base, rel);
  if (!fs.existsSync(ruta)) { console.error('FALTA el archivo ' + ruta); process.exit(1); }
  let t = fs.readFileSync(ruta, 'utf8'), huboCambio = false;
  const crlf = t.includes('\r\n');
  if (crlf) t = t.replace(/\r\n/g, '\n');
  for (const [viejo, nuevo] of pares) {
    if (t.includes(nuevo)) continue;                       // ya aplicado
    const n = cuenta(t, viejo);
    if (n !== 1) { console.error(`ABORTO: en ${rel} el fragmento aparece ${n} veces (debe ser 1):\n${viejo}`); process.exit(1); }
    t = t.replace(viejo, () => nuevo); huboCambio = true;
  }
  plan.push([ruta, crlf ? t.replace(/\n/g, '\r\n') : t, huboCambio]);
}
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
for (const [ruta, texto, hubo] of plan) {
  if (!hubo) { console.log('sin cambios (ya aplicado): ' + ruta); continue; }
  fs.copyFileSync(ruta, ruta + '.backup-devolucion-' + sello);
  fs.writeFileSync(ruta, texto);
  console.log('parchado: ' + ruta);
}
