#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ORANGE DOMOTICS — Genera el ESTADO DE CUENTA sobre la plantilla real.

  python3 generar-estado-cuenta.py datos.json salida.xlsx

Se RELLENA la plantilla (logos, celdas combinadas, formato de impresión).
La plantilla trae 5 renglones de pago (filas 19-23). Si hay más, se insertan
renglones y se recorre TODO lo que está debajo: valores, estilos, combinaciones,
alturas, imágenes, área de impresión y fórmulas (openpyxl no hace eso solo).
"""
import json
import sys
from copy import copy

import openpyxl
from openpyxl.drawing.spreadsheet_drawing import TwoCellAnchor
from openpyxl.worksheet.cell_range import CellRange

PRIMERA = 19
ULTIMA_BASE = 23
BASE = ULTIMA_BASE - PRIMERA + 1      # 5 renglones en la plantilla
FILA_NOTAS = 28                       # 28 sin color (leyenda), 29..32 azules
NOTAS_N = 5
COLS = 'ABCDEFG'


def desplazar(ws, desde, k):
    """Baja k filas todo lo que está en la fila `desde` o más abajo."""
    ultima = ws.max_row
    merges = [CellRange(str(m)) for m in ws.merged_cells.ranges]
    for m in list(ws.merged_cells.ranges):
        if m.min_row >= desde:
            ws.unmerge_cells(str(m))
    alturas = {r: ws.row_dimensions[r].height for r in range(desde, ultima + 1)}
    for r in range(ultima, desde - 1, -1):
        for c in range(1, 17):
            o = ws.cell(row=r, column=c)
            d = ws.cell(row=r + k, column=c)
            d.value = o.value
            d._style = copy(o._style)
        ws.row_dimensions[r + k].height = alturas.get(r)
    for r in range(desde, desde + k):
        for c in range(1, 17):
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


def paginar(ws, ultima, inicio_cierre):
    from openpyxl.worksheet.pagebreak import Break
    ancho_pt = 0.0
    for col in COLS:
        w = ws.column_dimensions[col].width or ws.sheet_format.defaultColWidth or 8.43
        ancho_pt += int(w * 7 + 5) * 0.75
    m = ws.page_margins
    util_w = (8.5 - m.left - m.right) * 72
    util_h = (11 - m.top - m.bottom) * 72
    escala = min(1.0, util_w / ancho_pt)
    cap = util_h / escala * 0.95                      # 5 % de holgura para no pasarnos
    def alto(r):
        h = ws.row_dimensions[r].height
        return h if h else (ws.sheet_format.defaultRowHeight or 13.2)
    total = sum(alto(r) for r in range(1, ultima + 1))
    # Si con una reducción de hasta ~28 % cabe en UNA hoja, se queda en una (como antes).
    if total <= util_h / escala / 0.72:
        ws.page_setup.fitToHeight = 1
        ws.row_breaks.brk = []
        return 1
    cortes, acc = [], 0.0
    for r in range(1, ultima + 1):
        h = alto(r)
        if acc + h > cap and acc > 0:
            cortes.append(r - 1); acc = h
        else:
            acc += h
    # El cierre completo (de la banda NOTAS al final) en una sola hoja
    if any(inicio_cierre <= c < ultima for c in cortes):
        cortes = [c for c in cortes if c < inicio_cierre]
        if (inicio_cierre - 1) not in cortes:
            cortes.append(inicio_cierre - 1)
    ws.row_breaks.brk = []
    for c in sorted(set(cortes)):
        ws.row_breaks.append(Break(id=c))
    return len(cortes) + 1


def fecha_es(iso):
    meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
             'septiembre', 'octubre', 'noviembre', 'diciembre']
    dias = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
    import datetime
    d = datetime.date.fromisoformat(iso)
    return f'{dias[d.weekday()]}, {meses[d.month - 1]} {d.day:02d}, {d.year}'


def fecha_corta(iso):
    import datetime
    if not iso:
        return None
    return datetime.date.fromisoformat(iso[:10])


def main(ruta_json, salida):
    d = json.load(open(ruta_json, encoding='utf-8'))
    wb = openpyxl.load_workbook(d['plantilla'])
    ws = wb.active
    pagos = d.get('pagos', [])
    servicios = d.get('servicios', [])
    # elaborado-iva-v1: los montos de servicios van CON IVA
    FIVA = 1 + (16 if d.get('ivaPct') is None else float(d['ivaPct'])) / 100
    extra = max(0, len(pagos) - BASE)

    # ── Sección SERVICIOS REALIZADOS (antes de RESUMEN DE PAGOS): un renglón por reporte ──
    s = 0
    if servicios:
        from openpyxl.styles import Alignment
        n = len(servicios)
        s = n + 4                                   # banda + encabezado + n renglones + subtotal + espacio
        desplazar(ws, 16, s)
        def estilo(dst, src):
            for c in range(1, 17):
                ws.cell(row=dst, column=c)._style = copy(ws.cell(row=src, column=c)._style)
            ws.row_dimensions[dst].height = ws.row_dimensions[src].height
        fmt_money = ws['C' + str(19 + s)].number_format
        estilo(16, 16 + s); ws.merge_cells('A16:G16'); ws['A16'] = 'SERVICIOS REALIZADOS'
        estilo(17, 18 + s)
        for col, txt in zip('ABCDG', ['#', 'FECHA', 'REPORTE', 'DESCRIPCIÓN', 'MONTO C/IVA']):
            ws[f'{col}17'] = txt
        ws.merge_cells('D17:F17')
        ws['G17'].alignment = Alignment(horizontal='right', vertical='center', shrink_to_fit=True)
        for i, sv in enumerate(servicios):
            r = 18 + i
            estilo(r, 19 + s)
            ws.merge_cells(f'D{r}:F{r}')
            ws[f'A{r}'] = i + 1
            ws[f'B{r}'] = fecha_corta(sv.get('fecha')); ws[f'B{r}'].number_format = 'dd/mm/yyyy'
            ws[f'C{r}'] = sv.get('folio') or ''
            ws[f'D{r}'] = (lambda t: t if len(t) <= 56 else t[:55].rstrip() + '…')(sv.get('descripcion') or '')
            ws[f'D{r}'].alignment = Alignment(horizontal='left', vertical='center', wrap_text=False)
            if sv.get('monto') is None:
                ws[f'G{r}'] = 'INCLUIDO' if sv.get('incluido') else 'SIN COSTO'
                ws[f'G{r}'].alignment = Alignment(horizontal='right', vertical='center')
            else:
                ws[f'G{r}'] = round(sv['monto'] * FIVA, 2); ws[f'G{r}'].number_format = fmt_money
        rt = 18 + n
        estilo(rt, 25 + s)
        ws[f'A{rt}'] = 'SUBTOTAL CON IVA'
        try: ws.unmerge_cells(f'A{rt}:B{rt}')
        except Exception: pass
        ws.merge_cells(f'A{rt}:C{rt}')
        ws[f'A{rt}'].alignment = Alignment(horizontal='left', vertical='center', indent=1)
        ws[f'G{rt}'] = f'=SUM(G18:G{rt - 1})'; ws[f'G{rt}'].number_format = fmt_money
        estilo(rt + 1, 15)

    if extra:
        desplazar(ws, ULTIMA_BASE + s + 1, extra)
        for i in range(extra):
            r = ULTIMA_BASE + s + 1 + i
            for c in range(1, 17):
                ws.cell(row=r, column=c)._style = copy(ws.cell(row=ULTIMA_BASE + s, column=c)._style)
            ws.row_dimensions[r].height = ws.row_dimensions[ULTIMA_BASE + s].height
            ws.merge_cells(f'F{r}:G{r}')
    p0 = PRIMERA + s
    ult = ULTIMA_BASE + s + extra
    tot = 25 + s + extra
    notas0 = FILA_NOTAS + s + extra
    fin = 34 + s + extra          # título "PAGO PENDIENTE / FINIQUITO"
    cab = 36 + s + extra
    r_tot = 37 + s + extra
    r_pag = 38 + s + extra
    r_sal = 39 + s + extra

    usd = d['moneda'] == 'USD'
    ws['E8'] = fecha_es(d['fechaActualizacion'])
    ws['D9'] = d['cliente']
    ws['D10'] = d['proyecto']
    ws['D11'] = d.get('cotizacion') or ''
    ws['D12'] = d['presupuesto']
    ws['D13'] = d['adicionales']
    ws['D14'] = d['moneda']
    # Elaborado por: un renglón más del bloque de datos (fila 15), con el mismo formato que MONEDA
    for c in range(1, 17):
        ws.cell(row=15, column=c)._style = copy(ws.cell(row=14, column=c)._style)
    ws.row_dimensions[15].height = ws.row_dimensions[14].height
    ws.merge_cells('D15:G15')
    ws['C15'] = 'ELABORADO POR:'
    ws['D15'] = (d.get('elaboradoPor') or '').upper()

    # Si la cuenta es en dólares, los formatos de $ ya sirven (USD y MXN usan $).
    for i in range(BASE + extra):
        r = p0 + i
        ws[f'A{r}'] = i + 1
        if i < len(pagos):
            p = pagos[i]
            ws[f'B{r}'] = fecha_corta(p['fecha'])
            ws[f'B{r}'].number_format = 'dd/mm/yyyy'
            ws[f'C{r}'] = p['monto'] if usd else None
            ws[f'D{r}'] = p['tipo'].upper()
            ws[f'E{r}'] = p['montoMxn']
            partes = [p.get('comentario') or '']
            if usd and p.get('tc'):
                partes.append(f"T.C. {p['tc']:.4f}")
            ws[f'F{r}'] = ' · '.join(x for x in partes if x)
        else:
            for col in 'BCDEF':
                ws[f'{col}{r}'] = None

    ws[f'C{tot}'] = f'=SUM(C{p0}:C{ult})'
    ws[f'E{tot}'] = f'=SUM(E{p0}:E{ult})'

    # Notas: el renglón 28 (sin color) lleva siempre la leyenda del IVA;
    # los 4 azules (29..32) son las notas del proyecto, una por renglón.
    from openpyxl.styles import Alignment
    ws[f'A{notas0}'] = d['leyendaIva']
    notas = [n for n in d.get('notas', []) if n.strip()][:4]
    for i in range(4):
        r = notas0 + 1 + i
        ws.merge_cells(f'A{r}:G{r}')
        c = ws[f'A{r}']
        c.value = notas[i] if i < len(notas) else None
        c.alignment = Alignment(horizontal='left', vertical='center', wrap_text=False, indent=1)

    ws[f'D{cab}'] = '=+D14'
    ws[f'D{r_tot}'] = '=+D12+D13'
    ws[f'D{r_pag}'] = f'=+C{tot}' if usd else f'=+E{tot}'
    ws[f'D{r_sal}'] = f'=+D{r_tot}-D{r_pag}'
    ws[f'F{r_tot}'] = ('DÓLARES AMERICANOS (USD)\nYA INCLUYE IVA' if usd
                       else 'MONEDA NACIONAL\nYA INCLUYE IVA')
    # Siempre en UNA hoja: con muchos pagos la página crece y el logo no debe brincar.
    ultima_fila = 41 + s + extra
    ws.print_area = f'A1:G{ultima_fila}'
    # Ancho: siempre 1 página. Alto: las que hagan falta; el cierre (notas + finiquito) nunca se parte:
    # si no cabe completo en la hoja donde empieza, salta a una hoja nueva, así la ÚLTIMA queda completa.
    ws.page_setup.paperSize = 1               # Carta
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    paginar(ws, ultima_fila, notas0 - 1)
    # Tipografía del estado de cuenta: Century Gothic en TODAS las celdas.
    for fila in ws.iter_rows(min_row=1, max_row=ultima_fila, min_col=1, max_col=7):
        for c in fila:
            try:
                f = copy(c.font)
                f.name = 'Century Gothic'
                f.scheme = None
                c.font = f
            except Exception:
                pass
    ws.sheet_properties.pageSetUpPr = openpyxl.worksheet.properties.PageSetupProperties(fitToPage=True)
    wb.save(salida)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
