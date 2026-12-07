#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ORANGE DOMOTICS — Genera el REPORTE MENSUAL DE ACTIVIDADES (Pólizas Etapa 2b) sobre la
plantilla real (formato de Sara, Reporte_Actividades.xlsx, sin sus datos de ejemplo).

  python3 generar-reporte-mensual.py datos.json salida.xlsx

La plantilla trae el encabezado (dos logos, título, MES, ÁREA, encabezado de tabla) en las
filas 1-8, 76 filas en blanco reservadas para datos (9-84) y el pie (RESUMEN EJECUTIVO/NOTAS
+ firmas) en las filas 85-94. Si las filas que llegan en `datos.json` no caben en esas 76,
se insertan las que falten ANTES de la fila del pie y se recorre todo lo de abajo (mismo
método `desplazar()` que ya usa generar-estado-cuenta.py: valores, estilos, combinaciones,
alturas e imágenes).
"""
import json
import sys
import math
from copy import copy

import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.drawing.image import Image as XLImage
from openpyxl.drawing.spreadsheet_drawing import TwoCellAnchor
from openpyxl.worksheet.cell_range import CellRange

PRIMERA = 9          # primera fila de datos en la plantilla
RESERVADAS = 76      # filas en blanco reservadas (9..84) antes del pie
PIE_INICIO = 85       # fila del pie en la plantilla (RESUMEN EJECUTIVO / NOTAS)

# Colores EXACTOS tomados del archivo real de Sara (Reporte_Actividades.xlsx):
# COMPLETADO y TERMINADO comparten el verde (se unifican); EN PROCESO y EN SEGUIMIENTO
# no llevan color en el formato de Sara (texto normal, sin relleno) — se respeta tal cual.
_ESTILO_ESTADO = {
    'COMPLETADO':    ('FFC6EFCE', 'FF006100', True),
    'TERMINADO':     ('FFC6EFCE', 'FF006100', True),
    'PENDIENTE':     ('FFFFEB9C', 'FF9C5700', True),
    'PROGRAMADO':    ('FFB4C6E7', 'FF1F497D', True),
    'EN PROCESO':    (None, None, False),
    'EN SEGUIMIENTO': (None, None, False),
}


def desplazar(ws, desde, k):
    """Baja k filas todo lo que está en la fila `desde` o más abajo (valores, estilos,
    combinaciones, alturas e imágenes). Igual que en generar-estado-cuenta.py."""
    if k <= 0:
        return
    ultima = ws.max_row
    merges = [CellRange(str(m)) for m in ws.merged_cells.ranges]
    for m in list(ws.merged_cells.ranges):
        if m.min_row >= desde:
            ws.unmerge_cells(str(m))
    alturas = {r: ws.row_dimensions[r].height for r in range(desde, ultima + 1)}
    for r in range(ultima, desde - 1, -1):
        for c in range(1, 6):
            o = ws.cell(row=r, column=c)
            d = ws.cell(row=r + k, column=c)
            d.value = o.value
            d._style = copy(o._style)
        ws.row_dimensions[r + k].height = alturas.get(r)
    for r in range(desde, desde + k):
        for c in range(1, 6):
            ws.cell(row=r, column=c).value = None
    for m in merges:
        if m.min_row >= desde:
            ws.merge_cells(start_row=m.min_row + k, end_row=m.max_row + k,
                            start_column=m.min_col, end_column=m.max_col)
    for im in ws._images:
        a = im.anchor
        if isinstance(a, TwoCellAnchor):
            if a._from.row + 1 >= desde:
                a._from.row += k
                a.to.row += k
            elif a.to.row + 1 >= desde:
                a.to.row += k


def _altura(texto, ancho_col=78):
    """Alto aproximado (puntos) de una celda con wrap_text, a ~78 caracteres por línea
    (columna DESCRIPCIÓN, Century Gothic 10, ancho de columna 85). Mismo renglón base
    de 13.2 pt que ya usa generar-estado-cuenta.py."""
    texto = str(texto or '')
    lineas = 0
    for linea in texto.split('\n'):
        lineas += max(1, math.ceil(len(linea) / ancho_col))
    return max(15.0, lineas * 13.2 + 6)


def _pinta_dato(ws, r, fila):
    fecha = fila.get('fecha') or ''
    folio = fila.get('folio')
    texto = fila.get('texto') or ''
    estatus = str(fila.get('estatus') or 'COMPLETADO').upper()
    fill_hex, color_hex, negrita = _ESTILO_ESTADO.get(estatus, (None, None, False))

    cB = ws.cell(row=r, column=2)
    cB.value = (fecha + ('\n' + folio if folio else ''))
    cB.font = Font(name='Century Gothic', size=10, bold=bool(folio))
    cB.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)

    cC = ws.cell(row=r, column=3)
    cC.value = texto
    cC.font = Font(name='Century Gothic', size=10)
    cC.alignment = Alignment(vertical='center', wrap_text=True)

    cD = ws.cell(row=r, column=4)
    cD.value = estatus
    cD.font = Font(name='Century Gothic', size=10, bold=negrita, color=color_hex)
    if fill_hex:
        cD.fill = PatternFill(fill_type='solid', fgColor=fill_hex, bgColor=fill_hex)
    cD.alignment = Alignment(horizontal='center', vertical='center')

    ws.row_dimensions[r].height = max(_altura(texto), _altura(fecha, 14))


def _pinta_seccion(ws, r, texto):
    c = ws.cell(row=r, column=3)
    c.value = texto
    c.font = Font(name='Century Gothic', size=10)
    ws.row_dimensions[r].height = 15.0


def main(ruta_json, salida):
    d = json.load(open(ruta_json, encoding='utf-8'))
    wb = openpyxl.load_workbook(d['plantilla'])
    ws = wb.active

    filas = d.get('filas', [])
    n = len(filas)
    extra = max(0, n - RESERVADAS)
    if extra:
        desplazar(ws, PIE_INICIO, extra)

    for i, fila in enumerate(filas):
        r = PRIMERA + i
        if fila.get('tipo') == 'seccion':
            _pinta_seccion(ws, r, fila.get('texto') or '')
        else:
            _pinta_dato(ws, r, fila)

    ws['B5'] = 'MES: ' + str(d.get('mes') or '')
    ws['B6'] = 'ÁREA: ' + str(d.get('area') or '')

    notas0 = PIE_INICIO + 1 + extra        # fila 86 + extra: caja de RESUMEN EJECUTIVO/NOTAS
    r_elab = PIE_INICIO + 6 + extra        # fila 91 + extra: "Elaborado por:"
    ws['B' + str(notas0)] = d.get('resumen') or None
    ws['B' + str(r_elab)] = 'Elaborado por: ' + str(d.get('elaboradoPor') or '').upper()

    logo = d.get('logoCliente')
    if logo:
        try:
            img = XLImage(logo)
            # mismo tamaño aproximado que trae la plantilla para el logo de Orange
            img.width, img.height = 280, 80
            ws.add_image(img, 'C1')
        except Exception:
            pass   # el reporte se genera igual sin logo si el archivo no es una imagen válida

    ultima_fila = PIE_INICIO + 9 + extra    # fila 94 + extra: última del pie (firma)
    ws.print_area = 'A1:D' + str(ultima_fila)
    ws.page_setup.paperSize = 1             # Carta
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr = openpyxl.worksheet.properties.PageSetupProperties(fitToPage=True)

    wb.save(salida)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
