#!/bin/bash
# revisar-menores.sh — SOLO LEE. Revisa en este servidor el estado de los pendientes menores. No cambia nada.
cd /root/orange-local || exit 1
echo "== Servidor: $(hostname) ($(hostname -I 2>/dev/null | awk '{print $1}'))"
echo
echo "== 1) Ventanitas del navegador (confirm/alert/prompt) por pantalla"
for f in public/*.html; do
  case "$f" in *respaldo*|*backup*) continue;; esac
  c=$(grep -o "confirm(\|alert(\|prompt(" "$f" | wc -l)
  [ "$c" -gt 0 ] && printf "   %-28s %s\n" "$(basename $f)" "$c"
done
echo
echo "== 2) Chip de vencimiento de pólizas en Cobranza"
grep -c -i "venc" public/cobranza.html | sed 's/^/   menciones de "venc" en cobranza.html: /'
grep -o -i "polizaVence\|chip[A-Za-z]*Venc[A-Za-z]*\|vencePoliza" public/cobranza.html server.js | sort | uniq -c | sed 's/^/   /'
echo
echo "== 3) IVA por cuenta en Cobranza (columnas de la tabla cobranza)"
node -e "
const D=require('./node_modules/better-sqlite3');const db=new D('datos.db',{readonly:true});
const cols=db.prepare('PRAGMA table_info(cobranza)').all().map(c=>c.name);
console.log('   columnas con iva:', cols.filter(c=>/iva/i.test(c)).join(', ')||'(ninguna)');
try{ const r=db.prepare('SELECT '+(cols.includes('iva_pct')?'iva_pct':cols.includes('con_iva')?'con_iva':'NULL')+' v, COUNT(*) n FROM cobranza GROUP BY 1').all(); console.log('   valores:', JSON.stringify(r)); }catch(e){ console.log('   ', e.message); }
"
echo
echo "== 4) Almacén: 'En proceso' vs 'En proceso de cierre'"
for f in public/almacen.html public/proyectos.html public/tablero.html server.js; do
  a=$(grep -o "En proceso de cierre" "$f" | wc -l); b=$(grep -o "En proceso" "$f" | wc -l)
  printf "   %-24s 'En proceso de cierre': %s   'En proceso' (total): %s\n" "$(basename $f)" "$a" "$b"
done
node -e "
const D=require('./node_modules/better-sqlite3');const db=new D('datos.db',{readonly:true});
console.log('   estatus de proyectos en la BD:', JSON.stringify(db.prepare('SELECT estatus, COUNT(*) n FROM proyectos GROUP BY estatus').all()));
"
echo
echo "== 5) Caché de /pdfs"
grep -n "app.use('/pdfs'" server.js | sed 's/^/   /'
echo
echo "== 6) Error de compresión 'br' en el log"
L=/root/.pm2/logs/orange-error.log
echo "   veces en el log: $(grep -c 'unsupported content encoding' $L 2>/dev/null)"
echo "   tamaño del log de errores: $(du -h $L 2>/dev/null | cut -f1)"
grep -B2 'unsupported content encoding "br"' $L 2>/dev/null | grep -v "^--" | grep -iv "at \|Unsupported" | tail -3 | sed 's/^/   antes del error: /'
systemctl is-active cloudflared 2>/dev/null | sed 's/^/   cloudflared: /'
echo
echo "== 7) Contraseñas débiles o por defecto (solo dice QUIÉN, no muestra contraseñas)"
node -e "
const D=require('./node_modules/better-sqlite3'),b=require('./node_modules/bcryptjs');const db=new D('datos.db',{readonly:true});
const comunes=['admin123','admin','1234','12345','123456','12345678','orange','orange123','password','prueba','prueba-1','qwerty'];
db.prepare(\"SELECT usuario, contrasena, COALESCE(estatus,'Activo') estatus FROM personal\").all().forEach(p=>{
  if(!p.contrasena){ console.log('   SIN CONTRASEÑA:', p.usuario, '('+p.estatus+')'); return; }
  const lista=comunes.concat([String(p.usuario||''), String(p.usuario||'')+'123', String(p.usuario||'')+'1234']);
  const hit=lista.find(c=>{ try{ return b.compareSync(c,p.contrasena); }catch(e){ return false; } });
  if(hit) console.log('   DÉBIL:', p.usuario, '('+p.estatus+')');
});
console.log('   (revisión terminada)');
"
echo
echo "== 8) Franja 'AMBIENTE DE PRUEBAS'"
grep -c "ambiente-pruebas" public/gas-shim.js | sed 's/^/   marcas en gas-shim.js: /'
echo
echo "== 9) Ollama / IA del dictado"
grep -c -i "ollama" server.js | sed 's/^/   menciones de ollama en server.js: /'
grep -o "GEMINI_MODEL = '[^']*'" server.js | sed 's/^/   /'
(env | grep -i ollama; pm2 env 0 2>/dev/null | grep -i ollama) | sed 's/=.*/=…/' | sed 's/^/   /'
echo
echo "== fin"
