#!/bin/bash
# revisar-parches.sh — SOLO LEE. Dice qué parches están aplicados en este servidor (busca su marca).
cd /root/orange-local || exit 1
for m in permisos-fase2-v1 menu-oculto-v1 permisos-cierre-v1 descargas-sesion-v1 cotizacion-leyenda-usd-v1 \
         cotizacion-lista-moneda-v1 cotizacion-barra-v1 cotizacion-pestanas-v1 cotizacion-lista-pagina-v1 \
         cotizacion-sin-nueva-v1 menu-plegable-v1 barras-scroll-v1 cotizacion-enviar-v1 polizas-e2a-v1 \
         polizas-e2b-v1 cot-editar-autorizada-v1 usuarios-solo-admin-v1 permisos-v2-v1 proyecto-sin-factura-v1 \
         cotizacion-margen-venta-v1; do
  if grep -qs "$m" server.js generar-cotizacion.py public/*.html public/gas-shim.js; then echo "OK    $m"; else echo "FALTA $m"; fi
done
md5sum server.js
