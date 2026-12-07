#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ORANGE DOMOTICS — Genera el Excel de una cotización sobre la plantilla real.   [formato-pdf-v6-listo]

  python3 generar-cotizacion.py datos.json salida.xlsx

Se RELLENA la plantilla, no se imita: así se conservan el logo, las imágenes,
las celdas combinadas, los anchos y el formato de impresión tal cual los tienes.

Estructura de la hoja (plantilla COTXXXXX):
  D4  título (código + proyecto, naranja)   D7 fecha · D8 ciudad · D9 cliente · D10 atención · D11 proyecto · D12 notas
  D16..D30  condiciones comerciales
  Filas 37..60  renglones de la tabla (24 disponibles; crece si hace falta)
  Filas 61..67  bloque de totales

Formato (igual a la cotización de referencia COT-17297):
  · Todo en MAYÚSCULAS (menos el correo y la fecha, que va en español largo: 30 de junio de 2026).
  · Columna B = MARCA (el modelo NUNCA sale: es interno). D = concepto. F = cantidad con 2 decimales.
  · Rubro (CCTV, NOTAS…) en negritas cursiva centrado, con línea arriba y abajo.
  · Alto de renglón = 30 + 10 por cada línea extra de la descripción.
  · Renglones numerados hasta el final de la tabla; la tabla se pagina sola (encabezado repetido en cada hoja,
    totales anclados al fondo de la última hoja, sin totales en las hojas intermedias).
  · Logos con su proporción real (sin estirar) y el águila sobre fondo blanco limpio.
  · Hoja 1: el espacio vertical se reparte hasta el pie de página.
  · Se restauran la línea azul bajo el título y el pie de página (openpyxl los dañaba).
"""
import json
import os
import re
import sys
import zipfile
import shutil
from copy import copy

import openpyxl
from openpyxl.styles import Font, Alignment, Border, Side, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.pagebreak import Break

FILA_PARTIDAS = 37        # primer renglón de la tabla en la plantilla
ULTIMA_PARTIDA = 60       # último renglón de la tabla
FILA_TOTALES = 61         # donde empieza el bloque de totales
RENGLONES_BASE = ULTIMA_PARTIDA - FILA_PARTIDAS + 1   # 24

MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
         'septiembre', 'octubre', 'noviembre', 'diciembre']
OSCURO = '1B1E1E'
FORMATO_PESOS = '_-"$"* #,##0.00_-;\\-"$"* #,##0.00_-;_-"$"* "-"??_-;_-@_-'
LINEA = Side(style='thin', color=OSCURO)

# ---- Medición de texto para el alto de renglón --------------------------
# ---- EDITABLE -------------------------------------------------------------------------------------------
# Texto de condición de pago que sale en NEGRITAS y MAYÚSCULAS a la derecha de "COND. COMERCIALES" (página 1), arriba del
# párrafo legal. Ejemplo:  CONDICION_PAGO_EXTRA = "Se requiere el 100% para la orden de compra de los materiales"
# Prioridad: 1) el dato "condicionPago" que mande el sistema  2) esta variable  3) lo que escribas en la celda D18 de la plantilla.
# Déjalo vacío ("") si no quieres texto extra.
CONDICION_PAGO_EXTRA = ""
# ---------------------------------------------------------------------------------------------------------

# Capacidad vertical de una hoja (en puntos de la hoja de cálculo). Los valores por omisión se miden con LibreOffice;
# calibrar-cotizacion.py los ajusta a TU servidor (fuentes y versión de LibreOffice) y los guarda en cot-calib.json:
#   hoja 1  -> el bloque de firmas termina ~27 pt arriba del pie de página
#   hojas de tabla -> el borde inferior de la tabla / caja de totales termina 18 pt arriba del pie de página
CAP_HOJA1 = 1156.0        # filas 2..31 (sin títulos repetidos)
CAP_HOJA_N = 1118.0       # hojas de tabla, INCLUYENDO las filas de título que se repiten (2..6)
try:
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cot-calib.json'), encoding='utf-8') as _f:
        _c = json.load(_f)
    CAP_HOJA1 = float(_c.get('cap1', CAP_HOJA1))
    CAP_HOJA_N = float(_c.get('capn', CAP_HOJA_N))
except Exception:
    pass
ALTO_TITULOS = 128.4      # filas 2..6
ALTO_ENCAB = 64.35        # encabezado de la tabla (filas 32..34): sin franjas oscuras debajo
ALTO_TOTALES = 156.0      # fila de subtotal + caja naranja (filas 61..67)
ALTO_MIN = 30.0

ANCHO_D_PT = 335.0        # ancho útil de la columna D (65.7 caracteres) en puntos
TAM_DESC = 9.0
_RUTAS_FUENTE = [
    '/usr/local/share/fonts/orange-gothic/OrangeGothicFallback-Regular.otf',
    '/usr/share/texmf/fonts/opentype/public/tex-gyre/texgyreadventor-regular.otf',
    '/usr/share/fonts/opentype/tex-gyre/texgyreadventor-regular.otf',
    '/usr/share/texlive/texmf-dist/fonts/opentype/public/tex-gyre/texgyreadventor-regular.otf',
]
_medidor = None
try:
    from PIL import ImageFont
    for _r in _RUTAS_FUENTE:
        if os.path.exists(_r):
            _f = ImageFont.truetype(_r, int(TAM_DESC * 10))
            _medidor = lambda t, _f=_f: _f.getlength(t) / 10.0
            break
except Exception:
    _medidor = None
if _medidor is None:
    _medidor = lambda t: len(t) * 5.4      # promedio medido de Century Gothic 9 pt en mayúsculas


def renglones_texto(texto, factor=1.0):
    """Cuántas líneas ocupa el texto al envolverse en la columna D (factor>1 para negritas)."""
    total = 0
    for parrafo in str(texto or '').split('\n'):
        palabras = parrafo.split()
        if not palabras:
            total += 1
            continue
        n, actual = 1, ''
        for p in palabras:
            tent = (actual + ' ' + p).strip()
            if _medidor(tent) * factor <= ANCHO_D_PT:
                actual = tent
            else:
                if actual:
                    n += 1
                actual = p
        total += n
    return max(1, total)


def alto_fila(texto, factor=1.0):
    return 30 + (renglones_texto(texto, factor) - 1) * 10


def mayus(v):
    return str(v).upper() if v not in (None, '') else v


def fecha_larga(s):
    m = re.match(r'^(\d{4})-(\d{1,2})-(\d{1,2})', str(s or ''))
    if not m:
        return s or ''
    a, me, di = int(m.group(1)), int(m.group(2)), int(m.group(3))
    return f'{di} de {MESES[me - 1]} de {a}'


def sin_modelo(desc, modelo):
    """El modelo es interno: si quedó escrito dentro de la descripción, se quita."""
    d = desc or ''
    m = (modelo or '').strip()
    if m:
        d = re.sub(r'\s*[-–—(\[·|/]*\s*' + re.escape(m) + r'\s*[)\]]?', ' ', d, flags=re.I)
        d = ' '.join(d.split()).strip(' -–—·|/,')
    return d


def negrita(celda, italica=None):
    f = celda.font
    celda.font = Font(name=f.name, size=f.size, bold=True, italic=f.italic if italica is None else italica,
                      color=f.color, underline=f.underline)


def limpiar(ws, fila):
    for col in 'ABCDEFGH':
        ws[f'{col}{fila}'] = None


def copiar_formato(ws, origen, destino):
    for col in 'ABCDEFGHIJ':
        o, d = ws[f'{col}{origen}'], ws[f'{col}{destino}']
        d._style = copy(o._style)
    if ws.row_dimensions[origen].height:
        ws.row_dimensions[destino].height = ws.row_dimensions[origen].height


def estilo_nota(celda, amarillo=False):
    """Texto de NOTAS: dentro de una fila normal, en negritas cursiva centrado."""
    f = celda.font
    celda.font = Font(name=f.name, size=f.size, bold=True, italic=True, color=f.color)
    celda.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
    if amarillo:
        celda.fill = PatternFill('solid', fgColor='FFFF00')


def linea_rubro(ws, fila, amarillo=False, arriba=True):
    """Rubro: negritas cursiva centrado. Línea negra ABAJO siempre; ARRIBA solo si el rubro va pegado al encabezado
    naranja (entre un bloque y otro no se dibuja línea negra: queda la cuadrícula normal)."""
    for col in 'ABCDEFGH':
        c = ws[f'{col}{fila}']
        b = c.border
        c.border = Border(left=b.left, right=b.right, top=LINEA if arriba else b.top, bottom=LINEA)
    d = ws[f'D{fila}']
    f = d.font
    d.font = Font(name=f.name, size=f.size, bold=True, italic=True, color=f.color)
    d.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)


def reparar_xlsx(ruta, azul_xml):
    """openpyxl convierte los saltos de línea del pie en '_x000a_' y descarta la línea azul
    del encabezado. Aquí se corrigen ambas cosas dentro del .xlsx ya guardado."""
    tmp = ruta + '.tmp'
    with zipfile.ZipFile(ruta) as zin, zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename.startswith('xl/worksheets/sheet') and item.filename.endswith('.xml'):
                t = data.decode('utf-8')
                t = t.replace('_x000a_', '\n').replace('_x000A_', '\n')
                data = t.encode('utf-8')
            elif item.filename.startswith('xl/drawings/drawing') and item.filename.endswith('.xml') and azul_xml:
                t = data.decode('utf-8')
                if 'prst="line"' not in t:
                    m = re.search(r'<(\w+):wsDr[^>]*>', t)
                    if m:       # dibujo con prefijo (xdr:)
                        pref = m.group(1)
                        linea = azul_xml if pref == 'xdr' else azul_xml.replace('xdr:', pref + ':')
                        t = t.replace(f'</{pref}:wsDr>', linea + f'</{pref}:wsDr>')
                    else:       # openpyxl escribe el dibujo sin prefijo
                        linea = azul_xml.replace('xdr:', '')
                        t = t.replace('</wsDr>', linea + '</wsDr>')
                    data = t.encode('utf-8')
            zout.writestr(item, data)
    shutil.move(tmp, ruta)


LINEA_AZUL = ('<xdr:twoCellAnchor><xdr:from><xdr:col>3</xdr:col><xdr:colOff>74084</xdr:colOff><xdr:row>4</xdr:row>'
              '<xdr:rowOff>154781</xdr:rowOff></xdr:from><xdr:to><xdr:col>8</xdr:col><xdr:colOff>0</xdr:colOff>'
              '<xdr:row>4</xdr:row><xdr:rowOff>169333</xdr:rowOff></xdr:to><xdr:cxnSp macro="">'
              '<xdr:nvCxnSpPr><xdr:cNvPr id="90" name="Linea titulo"/><xdr:cNvCxnSpPr/></xdr:nvCxnSpPr>'
              '<xdr:spPr><a:xfrm xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" flipV="1">'
              '<a:off x="2338917" y="1170781"/><a:ext cx="8626739" cy="14552"/></a:xfrm>'
              '<a:prstGeom xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" prst="line"><a:avLst/></a:prstGeom>'
              '<a:ln xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" w="57150"><a:solidFill><a:srgbClr val="77C6DB"/></a:solidFill></a:ln>'
              '</xdr:spPr></xdr:cxnSp><xdr:clientData/></xdr:twoCellAnchor>')




MARCAS = ['WESTERN DIGITAL', 'TP-LINK', 'DAHUA', 'HIKVISION', 'HILOOK', 'UBIQUITI', 'UNIFI', 'SEAGATE', 'EZVIZ', 'IMOU',
          'UNIVIEW', 'UNV', 'AXIS', 'HANWHA', 'LENEL', 'GRANDSTREAM', 'MIKROTIK', 'CISCO', 'SYSCOM', 'EPCOM', 'TVT',
          'SAMSUNG', 'KINGSTON', 'SANDISK', 'TOSHIBA', 'ZKTECO', 'SUPREMA', 'HID', 'PELCO', 'BOSCH', 'ALTRONIX',
          'FORTINET', 'RUCKUS', 'ARUBA', 'LUTRON', 'CRESTRON', 'SHELLY', 'SONOFF', 'TRENDNET', 'D-LINK', 'NETGEAR',
          'VIVOTEK', 'MILESIGHT', 'RUIJIE', 'GRANDSTREAM', 'YEALINK', 'FANVIL', 'APC', 'EATON', 'CYBERPOWER']
ALIAS_MARCA = {'UNIFI': 'UBIQUITI', 'UBNT': 'UBIQUITI', 'AIRMAX': 'UBIQUITI', 'WD': 'WESTERN DIGITAL'}
_MODELO_INI = re.compile(r'^\s*([A-Z0-9][A-Z0-9\-/\.]*)\s*(?:[-–—:]\s*)?', re.I)


def _parece_modelo(t):
    return (len(t) >= 5 and re.search(r'\d', t) and re.search(r'[A-Za-z]', t)
            and (('-' in t) or ('/' in t) or len(t) >= 6))


def separar_marca(desc, marca):
    """Devuelve (marca, descripcion). Si no hay marca, se toma del INICIO de la descripción (DAHUA, HIKVISION,
    WESTERN DIGITAL…) y se recorta de ahí; el modelo que venga pegado a la marca también se quita (es interno)."""
    d = ' '.join(str(desc or '').split())
    m = (marca or '').strip()
    resto = d
    if m:
        pat = r'^\s*' + r'\s+'.join(re.escape(x) for x in m.split()) + r'\b[\s\-–—:·|/,]*'
        r2 = re.sub(pat, '', d, flags=re.I)
        if r2 != d:
            resto = r2
            quito = True
        else:
            quito = False
    else:
        quito = False
        for b in sorted(set(MARCAS), key=len, reverse=True):
            mm = re.match(r'^\s*(' + r'\s+'.join(re.escape(x) for x in b.split()) + r')\b[\s\-–—:·|/,]*', d, re.I)
            if mm:
                m, resto, quito = mm.group(1).upper(), d[mm.end():], True
                break
        if not quito:
            mm = re.match(r'^\s*([A-Za-zÁÉÍÓÚÑ]{3,})\s+([A-Za-z0-9][A-Za-z0-9\-/\.]*)\b', d)
            if mm and mm.group(1).isupper() and _parece_modelo(mm.group(2)):
                m, resto, quito = mm.group(1), d[mm.end(1):].lstrip(' -–—:·|/,'), True
        if not m:
            # la marca viene en medio de la descripción (…8 PUERTOS UNIFI ULTRA…): se pone en MARCA y la descripción NO se toca
            mejor = None
            for b in sorted(set(MARCAS) | set(ALIAS_MARCA), key=len, reverse=True):
                mm = re.search(r'(?<![A-Za-z0-9])' + r'\s+'.join(re.escape(x) for x in b.split()) + r'(?![A-Za-z0-9])', d, re.I)
                if mm and (mejor is None or mm.start() < mejor[0]):
                    mejor = (mm.start(), b)
            if mejor:
                return ALIAS_MARCA.get(mejor[1], mejor[1]), d
    if m and m.upper() in ALIAS_MARCA:
        return ALIAS_MARCA[m.upper()], d        # UNIFI -> UBIQUITI (UNIFI es la línea de producto: se queda en la descripción)
    if quito:
        mm = _MODELO_INI.match(resto)
        if mm and _parece_modelo(mm.group(1)):
            resto = resto[mm.end():]
    resto = ' '.join(resto.split()).strip(' -–—·|/,')
    return (m or ''), (resto or d)


def sin_marca(desc, marca):
    """La marca va en su propia columna: si la descripción empieza con ella, se quita."""
    d = (desc or '').strip()
    m = (marca or '').strip()
    if m:
        pat = r'^\s*' + r'\s+'.join(re.escape(x) for x in m.split()) + r'\b[\s\-–—:·|/,]*'
        d2 = re.sub(pat, '', d, flags=re.I)
        if d2.strip():
            d = d2
    return ' '.join(d.split()).strip(' -–—·|/,')


def foto_limpia_isotipo(datos):
    """El águila trae píxeles semitransparentes en el borde que, al convertir a PDF, dejan un halo gris.
    Se corrige el color de esos píxeles con el de sus vecinos opacos y se aplana sobre blanco puro."""
    import io
    import numpy as np
    from PIL import Image, ImageFilter
    im = Image.open(io.BytesIO(datos)).convert('RGBA')
    a = np.array(im).astype(float)
    al = a[..., 3] / 255.0
    rgb = a[..., :3]
    opaco = (al > 0.97).astype(float)
    num = Image.fromarray(np.uint8(np.clip(rgb * opaco[..., None], 0, 255)))
    den = Image.fromarray(np.uint8(opaco * 255))
    nb = np.array(num.filter(ImageFilter.BoxBlur(3))).astype(float)
    db = np.array(den.filter(ImageFilter.BoxBlur(3))).astype(float) / 255.0
    vecino = np.where(db[..., None] > 0.02, nb / np.maximum(db[..., None], 0.02), rgb)
    limpio = np.where((al < 0.97)[..., None], np.clip(vecino, 0, 255), rgb)
    al2 = np.clip((al - 0.08) / 0.92, 0, 1)                 # el velo casi transparente se vuelve blanco
    out = limpio * al2[..., None] + 255.0 * (1 - al2[..., None])
    img = Image.fromarray(np.uint8(np.clip(out + 0.5, 0, 255)), 'RGB')
    img = img.resize((img.width * 2, img.height * 2), Image.LANCZOS)
    b = io.BytesIO()
    img.save(b, 'PNG', optimize=True)
    return b.getvalue(), im.size


def foto_aplanada(datos):
    import io
    from PIL import Image
    im = Image.open(io.BytesIO(datos)).convert('RGBA')
    al = im.getchannel('A').point(lambda v: 0 if v < 24 else v)
    im.putalpha(al)
    fondo = Image.new('RGBA', im.size, (255, 255, 255, 255))
    fondo.alpha_composite(im)
    img = fondo.convert('RGB').resize((im.width * 2, im.height * 2), Image.LANCZOS)
    b = io.BytesIO()
    img.save(b, 'PNG', optimize=True)
    return b.getvalue(), im.size


def poner_logos(ws, f):
    """Reemplaza las dos imágenes de la plantilla con su proporción real (sin estirar).
    f = factor con el que se estiraron las filas de la hoja 1."""
    import io
    from PIL import Image
    from openpyxl.drawing.image import Image as XLImage
    from openpyxl.drawing.spreadsheet_drawing import OneCellAnchor, AnchorMarker
    from openpyxl.drawing.xdr import XDRPositiveSize2D
    nuevas = []
    for im in list(ws._images):
        try:
            datos = im._data()
            a = im.anchor
            ancho_px, alto_px = Image.open(io.BytesIO(datos)).size
            desde = a._from
            if alto_px < 500 and ancho_px < 500:         # isotipo (águila)
                try:
                    png, (pw, ph) = foto_limpia_isotipo(datos)
                except Exception:           # sin numpy: se aplana sobre blanco solo con Pillow
                    png, (pw, ph) = foto_aplanada(datos)
                nuevo = XLImage(io.BytesIO(png))
                h = 1773110
                w = int(h * pw / ph)
                col_off = 352916 + int((1821960 - w) / 2)
                marker = AnchorMarker(col=0, colOff=col_off, row=0, rowOff=52515)
            else:                                        # logo "orange DOMOTICS"
                nuevo = XLImage(io.BytesIO(datos))
                h = int(1539203 * f)
                w = int(h * ancho_px / alto_px)
                col_off = max(0, 4059556 + int((4744784 - w) / 2))
                marker = AnchorMarker(col=desde.col, colOff=col_off, row=desde.row, rowOff=int(desde.rowOff * f))
            nuevo.anchor = OneCellAnchor(_from=marker, ext=XDRPositiveSize2D(cx=w, cy=h))
            nuevas.append(nuevo)
        except Exception as e:      # si algo falla se deja la imagen original
            nuevas.append(im)
    ws._images = nuevas


def instantanea(ws, fila):
    return {'h': ws.row_dimensions[fila].height,
            'c': {col: (copy(ws[f'{col}{fila}']._style), ws[f'{col}{fila}'].value) for col in 'ABCDEFGHIJ'}}


def estampar(ws, snap, fila, alto=None):
    for col, (est, val) in snap['c'].items():
        c = ws[f'{col}{fila}']
        c._style = copy(est)
        c.value = val
    ws.row_dimensions[fila].height = alto if alto is not None else snap['h']


def repartir(ws, filas, extra):
    """Reparte 'extra' puntos entre los renglones, SOLO en puntos enteros (LibreOffice redondea las alturas fraccionarias
    y el borde inferior de la tabla saltaba de 6 en 6 pt)."""
    filas = list(filas)
    if not filas or extra < 1:
        return
    n = int(extra)
    base, resto = divmod(n, len(filas))
    for i, x in enumerate(filas):
        ws.row_dimensions[x].height = (ws.row_dimensions[x].height or ALTO_MIN) + base + (1 if i < resto else 0)


def rangos(filas):
    """[12,13,14,20] -> ['12:14', '20'] (para sumar solo renglones de partidas aunque haya encabezados en medio)."""
    out, ini, ant = [], None, None
    for f in filas:
        if ini is None:
            ini = ant = f
        elif f == ant + 1:
            ant = f
        else:
            out.append((ini, ant)); ini = ant = f
    if ini is not None:
        out.append((ini, ant))
    return out


def suma_de(filas, col='H'):
    r = rangos(filas)
    if not r:
        return '0'
    return '+'.join(f'SUM({col}{a}:{col}{b})' if a != b else f'{col}{a}' for a, b in r)
def main():
    global FORMATO_PESOS  # cotizacion-moneda-v2
    if len(sys.argv) < 3:
        print('uso: generar-cotizacion.py datos.json salida.xlsx', file=sys.stderr)
        sys.exit(1)

    with open(sys.argv[1], encoding='utf-8') as f:
        d = json.load(f)

    USD = str(d.get('moneda') or '').upper() == 'USD'
    if USD:
        FORMATO_PESOS = FORMATO_PESOS.replace('"$"', '"US$"')
    plantilla = d.get('plantilla') or 'plantilla-cotizacion.xlsx'
    if os.path.abspath(plantilla) == os.path.abspath(sys.argv[2]):
        print('La plantilla no se sobrescribe. Elige otro archivo de salida.', file=sys.stderr)
        sys.exit(2)
    wb = openpyxl.load_workbook(plantilla)
    ws = wb.worksheets[0]
    ws.title = d['id'][:31]

    # ---- Encabezado -------------------------------------------------
    titulo = mayus((d['id'] + ' ' + (d.get('descripcion') or '')).strip())
    ws['D4'] = titulo                       # sale arriba de "Hoja 1 de 2", en ambas hojas
    ws['D7'] = fecha_larga(d.get('fecha', ''))
    ws['D7'].number_format = '@'
    ws['D8'] = mayus(d.get('ciudad', ''))
    ws['D9'] = mayus(d.get('cliente', ''))
    ws['D10'] = mayus(d.get('atencion', ''))
    ws['D11'] = titulo
    if d.get('notasProyecto'):
        ws['D12'] = mayus(d['notasProyecto'])

    # ---- Condiciones comerciales -----------------------------------
    cond = d.get('condiciones') or {}
    for celda, clave in [('D16', 'moneda'), ('D17', 'codigoMoneda'), ('D19', 'condComerciales'),
                         ('D20', 'vigencia'), ('D21', 'tiempoEntrega'), ('D22', 'instalacion'),
                         ('D23', 'jornada'), ('D24', 'garantia'), ('D26', 'entrega'),
                         ('D27', 'elaboro'), ('D28', 'reviso'), ('D29', 'correo'), ('D30', 'puesto')]:
        if cond.get(clave):
            ws[celda] = cond[clave] if clave == 'correo' else mayus(cond[clave])

    # ---- Condición de pago extra (D18, a la derecha de "COND. COMERCIALES") ----
    extra = (cond.get('condicionPago') or cond.get('condPago') or CONDICION_PAGO_EXTRA or ws['D18'].value or '')
    extra = ' '.join(str(extra).split())
    if extra:
        c18 = ws['D18']
        c18.value = mayus(extra)
        f18 = c18.font
        c18.font = Font(name='Century Gothic', size=f18.size or 16, bold=True, italic=f18.italic, color=f18.color)
        c18.alignment = Alignment(horizontal='left', vertical='top', wrap_text=True)
        lineas = -(-len(c18.value) // 66)
        ws.row_dimensions[18].height = (ws.row_dimensions[18].height or 20.4) + (lineas - 1) * 20

    # ---- Hoja 1: repartir el alto hasta el pie de página -------------
    suma1 = sum((ws.row_dimensions[r].height or 15) for r in range(2, 32))
    f = max(0.85, min(1.12, CAP_HOJA1 / suma1))
    for r in range(7, 32):
        h = ws.row_dimensions[r].height or 15
        ws.row_dimensions[r].height = round(h * f, 2)

    # ---- Armar los renglones de la tabla ----------------------------
    bloques = [b for b in (d.get('bloques') or []) if (b.get('partidas') or [])]
    filas = []
    for b in bloques:
        filas.append({'tipo': 'rubro', 'texto': mayus(b.get('nombre') or '')})
        for p in b['partidas']:
            filas.append({'tipo': 'partida', 'p': p})
        if len(bloques) > 1:
            filas.append({'tipo': 'subtotal', 'texto': 'SUBTOTAL ' + mayus(b.get('nombre') or '')})
    notas = [l.strip() for l in str(d.get('notas') or '').splitlines() if l.strip()]
    if notas:
        filas.append({'tipo': 'vacio'})
        filas.append({'tipo': 'vacio'})
        filas.append({'tipo': 'notas_t', 'texto': 'NOTAS'})
        for l in notas:
            filas.append({'tipo': 'nota', 'texto': mayus(l)})
    for r in filas:
        if r['tipo'] == 'partida':
            p = r['p']
            _marca, _desc = separar_marca(sin_modelo(p.get('descripcion', ''), p.get('modelo', '')), p.get('marca', ''))
            r['marca'] = mayus(_marca)
            r['desc'] = mayus(_desc)
            r['alto'] = alto_fila(r['desc'])
        elif r['tipo'] == 'nota':
            r['alto'] = alto_fila(r['texto'], 1.08)
        else:
            r['alto'] = ALTO_MIN

    # ---- Instantáneas de la plantilla (encabezado, renglón, totales) ---
    s_enc = [instantanea(ws, x) for x in range(32, 35)]
    s_ren = instantanea(ws, 38)              # el renglón 2 trae todos sus bordes (el 1 no tiene el de arriba)
    for _k in s_ren['c']:
        s_ren['c'][_k] = (s_ren['c'][_k][0], None)
    s_tot = [instantanea(ws, x) for x in range(61, 68)]

    # ---- Borrar todo lo que está de la fila 32 hacia abajo -----------
    for m in list(ws.merged_cells.ranges):
        if m.min_row >= 32:
            ws.merged_cells.ranges.remove(m)
    for (rr, cc) in [k for k in ws._cells if k[0] >= 32]:
        ws._cells.pop((rr, cc), None)
    for rr in [k for k in ws.row_dimensions if k >= 32]:
        del ws.row_dimensions[rr]

    # ---- Paginar ------------------------------------------------------
    area_mid = CAP_HOJA_N - ALTO_TITULOS - ALTO_ENCAB
    area_ult = area_mid - ALTO_TOTALES
    pendientes = list(filas)
    paginas = []
    while True:
        if sum(r['alto'] for r in pendientes) <= area_ult:
            paginas.append(pendientes)
            break
        tomar, usado = [], 0.0
        while pendientes and usado + pendientes[0]['alto'] <= area_mid:
            tomar.append(pendientes.pop(0))
            usado += tomar[-1]['alto']
        if not tomar:                       # un renglón más alto que una hoja: se obliga a entrar
            tomar.append(pendientes.pop(0))
        while len(tomar) > 1 and tomar[-1]['tipo'] in ('rubro', 'notas_t'):   # no dejar títulos huérfanos
            pendientes.insert(0, tomar.pop())
        paginas.append(tomar)
    # La última hoja no debe quedar solo con renglones vacíos: se le baja el final de la hoja anterior.
    if len(paginas) > 1 and not paginas[-1] and len(paginas[-2]) > 3:
        ant = paginas[-2]
        mover = [ant.pop() for _ in range(2)][::-1]
        while ant and ant[-1]['tipo'] in ('rubro', 'notas_t'):
            mover.insert(0, ant.pop())
        paginas[-1] = mover

    fila = 32
    consecutivo = 0
    filas_partida = []                      # todas las filas de partida (para el total)
    filas_subtotal = []
    bloque_actual = []                      # filas de partida del rubro en curso
    saltos = [31]
    for i, pag in enumerate(paginas):
        ultima = (i == len(paginas) - 1)
        # encabezado de la tabla (se repite en cada hoja)
        h0 = fila
        for k in range(3):
            estampar(ws, s_enc[k], fila + k)
        ws[f'B{h0}'] = 'MARCA'
        ws[f'D{h0}'] = 'CONCEPTO'
        ws[f'D{h0}']._style = copy(s_enc[0]['c']['B'][0])
        for rng in (f'A{h0}:A{h0 + 2}', f'B{h0}:C{h0 + 2}', f'D{h0}:D{h0 + 2}', f'E{h0}:E{h0 + 2}',
                    f'F{h0}:F{h0 + 2}', f'G{h0}:H{h0}'):
            ws.merge_cells(rng)
        fila += 3
        ini = fila
        usado = 0.0
        for r in pag:
            estampar(ws, s_ren, fila, r['alto'])
            usado += r['alto']
            if r['tipo'] == 'rubro':
                ws[f'D{fila}'] = r['texto']
                linea_rubro(ws, fila, arriba=(fila == ini))
                bloque_actual = []
            elif r['tipo'] == 'partida':
                p = r['p']
                consecutivo += 1
                ws[f'A{fila}'] = consecutivo
                ws[f'B{fila}'] = r['marca']
                ws[f'B{fila}'].alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
                ws[f'D{fila}'] = r['desc']
                ws[f'E{fila}'] = mayus(p.get('unidad', 'PZA'))
                ws[f'F{fila}'] = float(p.get('cantidad') or 0)
                ws[f'F{fila}'].number_format = '0.00'
                ws[f'G{fila}'] = float(p.get('precio') or 0)
                ws[f'H{fila}'] = f'=F{fila}*G{fila}'
                for _c in 'GH':
                    ws[f'{_c}{fila}'].number_format = FORMATO_PESOS
                filas_partida.append(fila)
                bloque_actual.append(fila)
            elif r['tipo'] == 'subtotal':
                ws[f'G{fila}'] = r['texto']
                negrita(ws[f'G{fila}'])
                ws[f'H{fila}'] = '=' + suma_de(bloque_actual)
                negrita(ws[f'H{fila}'])
                filas_subtotal.append(fila)
            elif r['tipo'] == 'vacio':
                consecutivo += 1
                ws[f'A{fila}'] = consecutivo
            elif r['tipo'] == 'notas_t':
                consecutivo += 1
                ws[f'A{fila}'] = consecutivo
                ws[f'D{fila}'] = r['texto']
                estilo_nota(ws[f'D{fila}'], amarillo=True)
            else:
                consecutivo += 1
                ws[f'A{fila}'] = consecutivo
                ws[f'D{fila}'] = r['texto']
                estilo_nota(ws[f'D{fila}'])
            fila += 1
        area = area_ult if ultima else area_mid
        sobra = area - usado
        if ultima:
            # renglones vacíos y numerados hasta el recuadro de totales; lo que sobre de alto se reparte entre ellos
            n_vacios = int(max(0, sobra) // ALTO_MIN)
            resto = max(0.0, sobra - n_vacios * ALTO_MIN)
            for k in range(n_vacios):
                consecutivo += 1
                estampar(ws, s_ren, fila, ALTO_MIN)
                ws[f'A{fila}'] = consecutivo
                fila += 1
            repartir(ws, range(ini, fila), resto)       # el sobrante, en puntos enteros, entre los renglones de la hoja
        else:
            # hoja intermedia: sin totales, la tabla llega hasta abajo (se reparte el sobrante entre los renglones)
            if sobra > 0 and fila > ini:
                repartir(ws, range(ini, fila), sobra)
            saltos.append(fila - 1)

    # ---- Totales (siempre al fondo de la última hoja) ------------------
    totales = fila
    for k in range(7):
        estampar(ws, s_tot[k], totales + k)
    if filas_subtotal:
        suma = '+'.join(f'H{x}' for x in filas_subtotal)
    else:
        suma = suma_de(filas_partida)
    iva_pct = float(d.get('ivaPct', 16)) / 100
    consecutivo += 1
    ws[f'A{totales}'] = consecutivo
    ws[f'G{totales}'] = 'SUBTOTAL'
    ws[f'H{totales}'] = f'={suma}'
    ws[f'H{totales + 1}'] = f'=H{totales}'
    ws[f'H{totales + 3}'] = f'=H{totales + 1}*{iva_pct}'
    ws[f'H{totales + 5}'] = f'=H{totales + 1}+H{totales + 3}'
    ws[f'G{totales + 3}'] = f'I V A  {int(round(iva_pct * 100))}%'
    for rng in (f'A{totales + 1}:F{totales + 6}', f'H{totales + 1}:H{totales + 2}',
                f'H{totales + 3}:H{totales + 4}', f'H{totales + 5}:H{totales + 6}'):
        ws.merge_cells(rng)

    if USD:
        for _k in (0, 1, 3, 5):
            ws[f'H{totales + _k}'].number_format = FORMATO_PESOS
        # cotizacion-leyenda-usd-v1: la leyenda del recuadro de totales dice la moneda de la cotización
        for _fila in range(totales, totales + 7):
            for _col in 'ABCDEFG':
                _c = ws[f'{_col}{_fila}']
                _v = _c.value
                if isinstance(_v, str) and 'NACIONAL' in _v.upper().replace(' ', ''):
                    try:
                        _c.value = 'D O L A R E S   A M E R I C A N O S'
                    except Exception:
                        pass
    # ---- Saltos de hoja, logos, impresión ------------------------------
    ws.row_breaks.brk = []
    for s in saltos:
        ws.row_breaks.append(Break(id=s))
    poner_logos(ws, f)
    # pdf-centrado-v1: márgenes izquierdo/derecho iguales, contenido centrado y columna # más angosta
    ws.column_dimensions['A'].width = 12.0
    ws.page_margins.left = 0.2362
    ws.page_margins.right = 0.2362
    ws.print_options.horizontalCentered = True
    ws.page_margins.bottom = 0.62           # deja bajar la tabla hasta 18 pt del pie (el pie queda en 0.315)
    ws.page_margins.header = 0.2            # LibreOffice recorta el encabezado si casi iguala al margen superior
    ws.print_area = f'A2:H{totales + 6}'
    wb.save(sys.argv[2])
    reparar_xlsx(sys.argv[2], LINEA_AZUL)
    print(json.dumps({'ok': True, 'archivo': sys.argv[2], 'partidas': len(filas_partida),
                      'hojas': 1 + len(paginas), 'filaTotales': totales}))


if __name__ == '__main__':
    main()
