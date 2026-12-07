#!/bin/bash
# ====================================================================
# ORANGE DOMOTICS — Restaurar la base desde un respaldo
# --------------------------------------------------------------------
#   ./restaurar.sh                        → restaura el respaldo más reciente
#   ./restaurar.sh datos-2026-08-13-02-00.db.gz  → restaura uno específico
#
# Antes de sobrescribir, guarda la base actual como datos.db.antes-de-restaurar
# por si la restauración era la equivocada.
# ====================================================================
set -e
cd "$(dirname "$0")"

RESP="respaldos/$1"
[ -z "$1" ] && RESP="$(ls -1 respaldos/datos-*.db.gz 2>/dev/null | tail -1)"

if [ ! -f "$RESP" ]; then
  echo "✖ No encuentro el respaldo: $RESP"
  echo "  Disponibles:"
  ls -1 respaldos/datos-*.db.gz 2>/dev/null | tail -10 || echo "  (ninguno)"
  exit 1
fi

echo "Voy a restaurar: $RESP"
read -p "Esto reemplaza datos.db. ¿Seguro? (escribe SI): " ok
[ "$ok" != "SI" ] && { echo "Cancelado."; exit 1; }

echo "→ Deteniendo el servidor…"
pm2 stop orange >/dev/null 2>&1 || echo "  (pm2 no estaba corriendo)"

if [ -f datos.db ]; then
  cp datos.db datos.db.antes-de-restaurar
  echo "→ Base actual guardada como datos.db.antes-de-restaurar"
fi

rm -f datos.db datos.db-wal datos.db-shm
gunzip -c "$RESP" > datos.db
echo "→ Restaurado."

echo "→ Verificando…"
node -e "
const D=require('better-sqlite3'); const d=new D('datos.db',{readonly:true});
console.log('  integridad:', d.pragma('integrity_check',{simple:true}));
['clientes','materiales','entradas','salidas','reportes'].forEach(t=>{
  console.log('  '+t.padEnd(14), d.prepare('SELECT COUNT(*) c FROM '+t).get().c);
});
"

echo "→ Aplicando migraciones de esquema…"
node db.js --migrar

echo "→ Levantando el servidor…"
pm2 start orange >/dev/null 2>&1 || pm2 restart orange >/dev/null 2>&1
echo "✔ Listo. Entra al sistema y revisa antes de borrar datos.db.antes-de-restaurar"
