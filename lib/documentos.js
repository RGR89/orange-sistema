/* lib/documentos.js — fila única para generar documentos (LibreOffice/python) y execFile con promesa (fase2-async-v1)
   fase2-modulos-v1: extraído de server.js sin cambios de lógica. */

const { execFile } = require('child_process');
const { promisify } = require('util');
/* fase2-async-v1: los programas externos (python3, soffice, pdfunite…) corren SIN bloquear el event loop. */
const execFileP = promisify(execFile);
/* fase2-async-v1: una sola fila para generar documentos. Evita que dos conversiones choquen con el mismo perfil
   de LibreOffice (-env:UserInstallation) o con el mismo archivo temporal; antes execFileSync las serializaba
   de hecho. Solo esperan entre sí los documentos: el resto de las peticiones sigue atendiéndose. */
let _colaDocs = Promise.resolve();
function _enColaDocs(trabajo) {
  const r = _colaDocs.then(trabajo);
  _colaDocs = r.catch(() => {});
  return r;
}

module.exports = { execFileP, _enColaDocs };
