/* aplicar-clientes-direccion-inline.js  (marca: clientes-direccion-inline-v1)
   Clientes: "+ Agregar" dirección ya NO abre ventanas (ni las del navegador ni un recuadro encima):
   el formulario aparece dentro de la misma pantalla del cliente, en una tarjeta debajo de la lista (a la izquierda de su ficha).
   Campos: Etiqueta + Dirección completa · Cancelar / Guardar · Enter guarda · Esc cierra · errores dentro de la tarjeta.
   Se cierra solo al guardar o al elegir otro cliente.
   Funciona tanto si tu clientes.html todavía usa las ventanitas del navegador como si ya aplicaste aplicar-clientes-direccion-modal.js
   (este parche sustituye a ese: no hace falta aplicar el de "modal").
   Solo toca public/clientes.html (respaldo *.backup-dirinline-<sello>). Sin reiniciar: Ctrl+F5.
   Uso (en /root/orange-local):  node aplicar-clientes-direccion-inline.js --simular
                                 node aplicar-clientes-direccion-inline.js */
const fs = require('fs'), path = require('path'), vm = require('vm');
const SIM = process.argv.includes('--simular');
const MARCA = 'clientes-direccion-inline-v1';
const F = path.join(__dirname, 'public', 'clientes.html');
if (!fs.existsSync(F)) { console.error('No encuentro ' + F); process.exit(1); }
const h = fs.readFileSync(F, 'utf8');
if (h.includes(MARCA)) { console.log('Ya estaba aplicado (' + MARCA + '). No hago nada.'); process.exit(0); }
const veces = (t, s) => t.split(s).length - 1;
if (veces(h, '</body>') !== 1) { console.error('ABORTO: esperaba un solo </body>. No escribí nada.'); process.exit(1); }
for (const a of ['class="conFicha"', 'function nuevaDireccion()', 'function elegir(', 'crearDireccion', 'var $ = function(id)']) {
  if (!h.includes(a)) { console.error('ABORTO: no encuentro "' + a + '" en clientes.html (¿es la pantalla de Clientes?). No escribí nada.'); process.exit(1); }
}
if (!/nuevaDireccion\(\)/.test(h) || veces(h, 'class="telon oculta" id="telon"') < 1) { console.error('ABORTO: clientes.html no tiene la estructura esperada. No escribí nada.'); process.exit(1); }

const BLOQUE = String.raw`
<!-- ${MARCA} -->
<style>
  .conFicha.conDir{grid-template-rows:auto 1fr}
  .conFicha.conDir > #ficha{grid-column:2;grid-row:1 / span 2}
  .conFicha.conDir > .tarjeta:first-child{grid-column:1;grid-row:1}
  .conFicha.conDir > #dirNueva{grid-column:1;grid-row:2}
  @media (max-width:1080px){
    .conFicha.conDir > #ficha,.conFicha.conDir > .tarjeta:first-child,.conFicha.conDir > #dirNueva{grid-column:1;grid-row:auto}
  }
  #dirNueva .cabDir{padding:16px 20px 0;font-size:11.5px;font-weight:700;letter-spacing:.04em;color:var(--texto-2);text-transform:uppercase}
  #dirNueva h2{font-size:16px;font-weight:800;padding:4px 20px 0;margin:0}
  #dirNueva .campos{padding:14px 20px;display:grid;gap:14px}
  #dirNueva .dosCol{display:grid;grid-template-columns:200px 1fr;gap:14px}
  @media (max-width:640px){ #dirNueva .dosCol{grid-template-columns:1fr} }
  #dirNueva .pieDir{padding:14px 20px 16px;border-top:1px solid var(--linea);display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}
  #dirNueva .errorForma{margin:0 20px}
</style>
<script>
(function(){ /* ${MARCA} */
  var CLI = '';
  function cont(){ return document.querySelector('.conFicha'); }
  function nombreCli(id){
    try { var r = (typeof reg === 'function') ? reg(id) : null; return r ? (r.nombre || '') : ''; } catch (e) { return ''; }
  }
  function crea(){
    var t = $('dirNueva'); if (t) return t;
    t = document.createElement('div'); t.className = 'tarjeta'; t.id = 'dirNueva'; t.style.marginBottom = '0'; t.style.display = 'none';
    t.innerHTML =
      '<div class="cabDir" id="dirCli"></div><h2>Nueva dirección</h2>' +
      '<div class="errorForma oculta" id="errorDir" style="margin-top:12px"></div>' +
      '<div class="campos"><div class="dosCol">' +
        '<div class="campo"><label for="dirEtiqueta">Etiqueta</label><input id="dirEtiqueta" type="text" maxlength="40" autocomplete="off">' +
          '<div class="pista">Casa, Oficina, Obra…</div></div>' +
        '<div class="campo"><label for="dirTexto">Dirección completa</label><input id="dirTexto" type="text" autocomplete="off"></div>' +
      '</div></div>' +
      '<div class="pieDir"><button class="btn sec" type="button" onclick="cierraDireccion()">Cancelar</button>' +
        '<button class="btn pri" type="button" id="btnDir" onclick="guardaDireccion()">Guardar dirección</button></div>';
    cont().appendChild(t);
    $('dirEtiqueta').addEventListener('keydown', function(e){ if (e.key === 'Enter') { e.preventDefault(); $('dirTexto').focus(); } });
    $('dirTexto').addEventListener('keydown', function(e){ if (e.key === 'Enter') { e.preventDefault(); guardaDireccion(); } });
    document.addEventListener('keydown', function(e){
      var d = $('dirNueva');
      if (e.key === 'Escape' && d && d.style.display !== 'none' && ($('telon').classList.contains('oculta'))) cierraDireccion();
    });
    return t;
  }
  window.nuevaDireccion = function(){
    if (!ELEGIDO) return;
    var t = crea(); CLI = ELEGIDO;
    $('dirCli').textContent = nombreCli(CLI);
    $('dirEtiqueta').value = 'Obra'; $('dirTexto').value = '';
    $('errorDir').classList.add('oculta'); $('btnDir').disabled = false;
    cont().classList.add('conDir'); t.style.display = '';
    t.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    $('dirTexto').focus();
  };
  window.cierraDireccion = function(){
    var t = $('dirNueva'); if (t) t.style.display = 'none';
    var c = cont(); if (c) c.classList.remove('conDir');
  };
  function error(m){ var e = $('errorDir'); e.textContent = m; e.classList.remove('oculta'); }
  window.guardaDireccion = function(){
    var etiqueta = String($('dirEtiqueta').value).trim(), direccion = String($('dirTexto').value).trim();
    if (!direccion) { error('La dirección es obligatoria.'); $('dirTexto').focus(); return; }
    if (!CLI) { error('Elige primero un cliente.'); return; }
    $('btnDir').disabled = true;
    google.script.run
      .withSuccessHandler(function(){ $('btnDir').disabled = false; cierraDireccion(); cargar(); })
      .withFailureHandler(function(e){ $('btnDir').disabled = false; error(e && e.message ? e.message : String(e)); })
      .crearDireccion(TOKEN, { idCliente: CLI, etiqueta: etiqueta, direccion: direccion });
  };
  /* al elegir otro cliente, la tarjeta se cierra (era para el anterior) */
  var elegirOrig = window.elegir;
  if (typeof elegirOrig === 'function') window.elegir = function(id){
    if (id !== CLI) cierraDireccion();
    return elegirOrig.apply(this, arguments);
  };
})();
</script>
`;
const out = h.replace('</body>', () => BLOQUE + '</body>');
const sc = [...out.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
for (const s of sc) { try { new vm.Script(s); } catch (e) { console.error('ABORTO: un script de clientes.html no compila: ' + e.message); process.exit(1); } }
if (SIM) { console.log('SIMULACIÓN OK: el formulario de dirección aparecerá dentro de la pantalla del cliente (tarjeta bajo la lista). No escribí nada.'); process.exit(0); }
const sello = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
fs.copyFileSync(F, F + '.backup-dirinline-' + sello);
fs.writeFileSync(F, out);
console.log('LISTO. Respaldo: public/clientes.html.backup-dirinline-' + sello + '\nAhora: Ctrl+F5 en el navegador (no hace falta pm2 restart).');
