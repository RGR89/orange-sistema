#!/bin/bash
# inventario-sistema.sh — SOLO LEE. Lista lenguajes, programas y versiones del sistema Orange.
# Uso: bash inventario-sistema.sh [carpeta-del-servidor]     (por omisión /root/orange-local)
D="${1:-/root/orange-local}"
v(){ printf '%-26s' "$1"; shift; if [ "$1" != bash ] && ! command -v "$1" >/dev/null 2>&1; then echo "no instalado"; else "$@" 2>&1 | head -1; fi; }
echo "== Sistema =="; v "Sistema operativo" bash -c '. /etc/os-release; echo "$PRETTY_NAME"'; v "Kernel" uname -r
echo; echo "== Lenguajes / motores =="
v "Node.js" node -v; v "npm" npm -v; v "Python 3" python3 -V; v "PHP" php -v
v "SQLite (CLI)" sqlite3 --version
echo; echo "== Procesos / servicios =="
v "PM2" pm2 -v; v "cloudflared (túnel)" cloudflared --version
echo; echo "== Documentos y PDF =="
v "LibreOffice (PDF)" soffice --version; v "pdftotext (poppler)" bash -c 'pdftotext -v 2>&1 | head -1'; v "qpdf" bash -c 'qpdf --version | head -1'
echo; echo "== Python: librerías =="
python3 - <<'P' 2>&1
for m in ["openpyxl","PIL","numpy","pypdf","lxml"]:
    try:
        x=__import__(m); print("%-26s%s"%(m, getattr(x,"__version__","(sin versión)")))
    except Exception: print("%-26s%s"%(m,"no instalado"))
P
echo; echo "== Node: dependencias de la app ($D) =="
if [ -f "$D/package.json" ]; then node -e '
const p=require(process.argv[1]+"/package.json");const d=Object.assign({},p.dependencies);
for(const k of Object.keys(d)){let v="?";try{v=require(process.argv[1]+"/node_modules/"+k+"/package.json").version}catch(e){} console.log(k.padEnd(26)+v+"   (pedido: "+d[k]+")")}' "$D"; else echo "no hay package.json"; fi
echo; echo "== Tipografías =="
fc-list 2>/dev/null | grep -i -E "century gothic|poppins" | sed 's/:.*style/  style/' | sort -u | head -6
echo; echo "== Tamaño del código (líneas) =="
for e in js py html css; do printf '%-26s' ".$e"; find "$D" -maxdepth 2 -name "*.$e" -not -path "*/node_modules/*" -not -name "*backup*" -not -name "_respaldo*" 2>/dev/null | xargs cat 2>/dev/null | wc -l; done
echo; echo "== Archivos principales =="
ls -lh "$D"/*.js "$D"/*.py "$D"/*.xlsx 2>/dev/null | awk '{print $5"  "$9}' | head -30
printf '%-26s' "Páginas (public/*.html)"; ls "$D"/public/*.html 2>/dev/null | grep -v -E "backup|_respaldo" | wc -l
