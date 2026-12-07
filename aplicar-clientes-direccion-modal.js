/* aplicar-clientes-direccion-modal.js  (marca: clientes-direccion-modal-v1)
   Clientes: "Nueva dirección" ya no abre las ventanitas del navegador ("192.168.88.80:3000 dice…"):
   ahora se captura dentro de la misma página, en una ventana con el mismo estilo que los demás formularios
   (Etiqueta + Dirección completa, Cancelar / Guardar, Enter guarda, Esc cierra, errores dentro de la ventana).
   Solo toca public/clientes.html (respaldo *.backup-dirmodal-<sello>). No hace falta reiniciar: Ctrl+F5.
   Uso (en /root/orange-local):  node aplicar-clientes-direccion-modal.js --simular
                                 node aplicar-clientes-direccion-modal.js */
const fs = require('fs'), path = require('path'), vm = require('vm');
const SIM = process.argv.includes('--simular');
const MARCA = 'clientes-direccion-modal-v1';
const F = path.join(__dirname, 'public', 'clientes.html');
if (!fs.existsSync(F)) { console.error('No encuentro ' + F); process.exit(1); }
let h = fs.readFileSync(F, 'utf8');
if (h.includes(MARCA)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }

const VIEJO =
`  var etiqueta = prompt('Etiqueta de la dirección (Casa, Oficina, Obra…):', 'Obra');
  if (etiqueta === null) return;
  var direccion = prompt('Dirección completa:');
  if (!direccion) return;
  google.script.run
    .withSuccessHandler(function(){ cargar(); })
    .withFailureHandler(function(e){ alert(e && e.message ? e.message : e); })
    .crearDireccion(TOKEN, { idCliente: ELEGIDO, etiqueta: etiqueta, direccion: direccion });
}
`;
const n = h.split(VIEJO).length - 1;
if (n !== 1) { console.error('ABORTO: el bloque de nuevaDireccion() aparece ' + n + ' veces (esperaba 1). Tu clientes.html es distinto al que conozco. No escribí nada. Mándame public/clientes.html.'); process.exit(1); }
for (const a of ['class="telon oculta"', '.errorForma.oculta', 'var $ = function(id)']) {
  if (!h.includes(a)) { console.error('ABORTO: no encuentro "' + a + '" en clientes.html. No escribí nada.'); process.exit(1); }
}

const NUEVO =
`  abreDireccion();   /* ${MARCA} */
}
/* ── ${MARCA}: ventana propia (en la misma página) para capturar la dirección ── */
var DIR_CLI = '';
function abreDireccion(){
  var f = $('telonDir');
  if (!f) {
    f = document.createElement('div'); f.className = 'telon oculta'; f.id = 'telonDir';
    f.innerHTML =
      '<div class="dialogo" role="dialog" aria-modal="true" aria-labelledby="tituloDir">' +
        '<h2 id="tituloDir">Nueva dirección</h2>' +
        '<div class="errorForma oculta" id="errorDir"></div>' +
        '<div class="campos">' +
          '<div class="campo"><label for="dirEtiqueta">Etiqueta</label><input id="dirEtiqueta" type="text" maxlength="40" autocomplete="off">' +
            '<div class="pista">Casa, Oficina, Obra…</div></div>' +
          '<div class="campo"><label for="dirTexto">Dirección completa</label><textarea id="dirTexto" rows="3" autocomplete="off"></textarea></div>' +
        '</div>' +
        '<div class="pieDialogo"><button class="btn sec" type="button" onclick="cierraDireccion()">Cancelar</button>' +
          '<button class="btn pri" type="button" id="btnDir" onclick="guardaDireccion()">Guardar</button></div>' +
      '</div>';
    document.body.appendChild(f);
    f.addEventListener('click', function(e){ if (e.target === f) cierraDireccion(); });
    $('dirEtiqueta').addEventListener('keydown', function(e){ if (e.key === 'Enter') { e.preventDefault(); $('dirTexto').focus(); } });
    $('dirTexto').addEventListener('keydown', function(e){ if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); guardaDireccion(); } });
    document.addEventListener('keydown', function(e){ if (e.key === 'Escape' && !$('telonDir').classList.contains('oculta')) cierraDireccion(); });
  }
  DIR_CLI = ELEGIDO;
  $('dirEtiqueta').value = 'Obra'; $('dirTexto').value = '';
  $('errorDir').classList.add('oculta'); $('btnDir').disabled = false;
  f.classList.remove('oculta'); document.body.style.overflow = 'hidden';
  $('dirTexto').focus();
}
function cierraDireccion(){
  var f = $('telonDir'); if (f) f.classList.add('oculta');
  document.body.style.overflow = '';
}
function errorDireccion(t){ var e = $('errorDir'); e.textContent = t; e.classList.remove('oculta'); }
function guardaDireccion(){
  var etiqueta = String($('dirEtiqueta').value).trim(), direccion = String($('dirTexto').value).trim();
  if (!direccion) { errorDireccion('La dirección es obligatoria.'); $('dirTexto').focus(); return; }
  if (!DIR_CLI) { errorDireccion('Elige primero un cliente.'); return; }
  $('btnDir').disabled = true;
  google.script.run
    .withSuccessHandler(function(){ $('btnDir').disabled = false; cierraDireccion(); cargar(); })
    .withFailureHandler(function(e){ $('btnDir').disabled = false; errorDireccion(e && e.message ? e.message : String(e)); })
    .crearDireccion(TOKEN, { idCliente: DIR_CLI, etiqueta: etiqueta, direccion: direccion });
}
`;
const out = h.replace(VIEJO, () => NUEVO);
const sc = [...out.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
for (const s of sc) { try { new vm.Script(s); } catch (e) { console.error('ABORTO: un script de clientes.html no compila: ' + e.message); process.exit(1); } }
if (SIM) { console.log('SIMULACIÓN OK: se reemplazan las 2 ventanitas del navegador por una ventana dentro de la página. No escribí nada.'); process.exit(0); }
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
fs.copyFileSync(F, F + '.backup-dirmodal-' + sello);
fs.writeFileSync(F, out);
console.log('LISTO. Respaldo: public/clientes.html.backup-dirmodal-' + sello + '\nAhora: Ctrl+F5 en el navegador (no hace falta pm2 restart).');
