/* modules/descargas.js — rutas GET /descargar/* de órdenes, reportes, cotizaciones y facturas
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. server.js lo carga en orden con cargar(ctx).
   ctx trae api, app, _permAls y lo que publican los módulos anteriores; ctx.X = algo de un módulo posterior
   o que otro módulo reemplaza (se lee al momento de usarse). */
const path = require('path');
const storage = require('../lib/storage');
const { db } = require('../db');
const { generarPdfOrden } = require('../pdf-orden');
const { _ruta, _kDescarga } = require('../lib/archivos');
const { _enColaDocs } = require('../lib/documentos');
const { validarSesion } = require('../lib/sesion');

module.exports = function cargar(ctx) {
  const { app, _puedeAdmin, _pdfReporteCompleto } = ctx;

  app.get('/descargar/orden/:tipo/:folio', (req, res) => {
    const tipo = req.params.tipo === 'entradas' ? 'entradas' : 'salidas';
    const folio = String(req.params.folio || '').replace(/[^A-Za-z0-9-]/g, '');
    try {
      const ruta = _ruta('pdfs', folio + '.pdf');   /* fase2-storage-v1 */
      generarPdfOrden(db, tipo, folio, ruta);
      res.sendFile(ruta);
    } catch (e) {
      res.status(404).send('No se pudo generar el PDF: ' + e.message);
    }
  });
  app.get('/descargar/reporte/:folio', async (req, res) => {   /* fase2-async-v1 */
    const folio = String(req.params.folio || '').replace(/[^A-Za-z0-9-]/g, '');
    try {
      const kRuta = storage.clave('pdfs', folio + '.pdf');   /* fase2-storage-v1 */
      await _enColaDocs(() => _pdfReporteCompleto(folio, kRuta));
      db.prepare('UPDATE reportes SET url_pdf=? WHERE folio=?').run('/pdfs/' + folio + '.pdf', folio);
      res.sendFile(storage.rutaLocal(kRuta));
    } catch (e) {
      res.status(404).send('No se pudo generar el PDF: ' + e.message);
    }
  });

  /* consultas-excel-sat-v1 */
  app.get('/descargar/cotizacion-sat/:archivo', (req, res) => {
    const kf = _kDescarga('cotizaciones-sat', req.params.archivo);   /* fase2-storage-v1 */
    if (!kf || !/\.xlsx$/.test(kf) || !storage.existeArchivoSync(kf)) return res.status(404).send('No encuentro ese archivo. Genéralo de nuevo.');
    res.download(storage.rutaLocal(kf));
  });

  /* administrativo-facturas-v1: descarga de factura (requiere sesión) */
  app.get('/descargar/factura/:id/:tipo', (req, res) => {
    const u = validarSesion(String(req.query.t || ''));
    if (!_puedeAdmin(u)) return res.status(403).send('Sin acceso.');
    const f = db.prepare('SELECT * FROM documentos WHERE id=? AND COALESCE(eliminado,0)=0').get(+req.params.id);
    if (!f) return res.status(404).send('No encuentro esa factura.');
    const n = req.params.tipo === 'xml' ? f.archivo_xml : f.archivo_pdf;
    const k = n ? storage.clave('facturas', String(f.id_proyecto).replace(/[^\w.-]/g, '_'), n) : null;   /* fase2-storage-v1 */
    if (!k || !storage.existeArchivoSync(k)) return res.status(404).send('El archivo no está en el servidor.');
    res.download(storage.rutaLocal(k), n);
  });
  app.get('/descargar/cotizacion/:archivo', (req, res) => {
    res.set('Cache-Control', 'no-store'); /* cotizacion-refrescar-pdf-v1 */
    const kf = _kDescarga('cotizaciones', req.params.archivo);   /* fase2-storage-v1 */
    if (!kf || !storage.existeArchivoSync(kf)) return res.status(404).send('No encuentro ese archivo. Genéralo de nuevo.');
    const f = storage.rutaLocal(kf);
    if (req.query.ver) {   /* cotizacion-imprimir-v1: para imprimir se abre en el navegador, no se descarga */
      res.set('Content-Disposition', 'inline; filename="' + path.basename(f) + '"');
      return res.sendFile(f);
    }
    /* aplicar-cotizacion-nombre-archivo: COT-0060 CLIENTE Descripción.ext */
    let nombreDescarga = path.basename(f);
    try {
      const ext = path.extname(f), _bas = path.basename(f, ext), esCat = /-catalogo$/i.test(_bas), id = _bas.replace(/-catalogo$/i, '');   /* cotizacion-catalogo-v1 */
      const c = db.prepare('SELECT c.cliente AS cli, c.descripcion AS des, k.nombre AS nom FROM cotizaciones c LEFT JOIN clientes k ON k.id=c.id_cliente WHERE c.id=?').get(id);
      if (c) {
        const limpia = s => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
        const partes = [id, esCat ? 'CATALOGO DE CONCEPTOS' : '', limpia(c.cli || c.nom), limpia(c.des).slice(0, 70).trim()].filter(Boolean);
        nombreDescarga = partes.join(' ').replace(/[. ]+$/, '') + ext;
      }
    } catch (e) { /* si algo falla se baja con el nombre de siempre */ }
    res.download(f, nombreDescarga);
  });

  // Dispatcher: POST /api/<funcion> con body = [arg1, arg2, ...]
};
