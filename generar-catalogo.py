#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ORANGE DOMOTICS — Catálogo de conceptos de una cotización (SIN PRECIOS).   [cotizacion-catalogo-v1]

  python3 generar-catalogo.py datos.json salida.xlsx

Es para el técnico o para mandar a cotizar equipo. Usa la misma plantilla que la cotización
(águila, título naranja con línea azul, letra Century Gothic, encabezado naranja de la tabla,
pie de página) pero:
  · Sin condiciones comerciales, sin precios, sin importes, sin totales y sin la moneda.
  · Columnas en este orden:  #  ·  MARCA  ·  MODELO  ·  DESCRIPCIÓN  ·  CANT  ·  UN
  · Aquí el MODELO SÍ sale (en la cotización al cliente es interno).
  · Rubros (CCTV, REDES…) igual que en la cotización; el encabezado de la tabla se repite en cada hoja.
Reutiliza las funciones de generar-cotizacion.py (logos, línea azul, pie de página, separar marca).
"""
import importlib.util
import json
import os
import re
import sys
from copy import copy

import openpyxl
from openpyxl.styles import Alignment, Font
from openpyxl.worksheet.pagebreak import Break

AQUI = os.path.dirname(os.path.abspath(__file__))
_spec = importlib.util.spec_from_file_location('gencot', os.path.join(AQUI, 'generar-cotizacion.py'))
G = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(G)

# Anchos (la suma A..H es la misma que en la cotización: la hoja se imprime a la misma escala)
ANCHOS = {'A': 10.0, 'B': 19.5, 'C': 1.0, 'D': 24.0, 'E': 82.4, 'F': 12.0, 'G': 12.0, 'H': 0.0}
ANCHO_DESC_PT = 335.0 * ANCHOS['E'] / 65.66     # la cotización mide 335 pt en 65.66 de ancho
ANCHO_MOD_PT = 335.0 * ANCHOS['D'] / 65.66
ANCHO_MAR_PT = 335.0 * ANCHOS['B'] / 65.66
FILA_TABLA = 13          # aquí empieza el encabezado de la tabla en la hoja 1


def lineas(texto, ancho_pt):
    n = 0
    for par in str(texto or '').split('\n'):
        n += max(1, -(-int(G._medidor(par) + 0.5) // int(ancho_pt))) if par.strip() else 1
    return max(1, n)


def alto(marca, modelo, desc):
    G.ANCHO_D_PT = ANCHO_DESC_PT
    n = max(G.renglones_texto(desc), lineas(modelo, ANCHO_MOD_PT), lineas(marca, ANCHO_MAR_PT))
    return G.ALTO_MIN + (n - 1) * 10


def cantidad(v):
    try:
        x = float(v or 0)
    except Exception:
        return v
    return int(x) if abs(x - round(x)) < 1e-9 else x


def main():
    if len(sys.argv) < 3:
        print('uso: generar-catalogo.py datos.json salida.xlsx', file=sys.stderr)
        sys.exit(1)
    with open(sys.argv[1], encoding='utf-8') as f:
        d = json.load(f)
    plantilla = d.get('plantilla') or os.path.join(AQUI, 'plantilla-cotizacion.xlsx')
    if os.path.abspath(plantilla) == os.path.abspath(sys.argv[2]):
        print('La plantilla no se sobrescribe.', file=sys.stderr)
        sys.exit(2)
    wb = openpyxl.load_workbook(plantilla)
    ws = wb.worksheets[0]
    ws.title = (d['id'] + ' CATALOGO')[:31]

    # ---- Estilos que se toman de la plantilla antes de borrar ----------
    s_enc = [G.instantanea(ws, x) for x in range(32, 35)]
    s_ren = G.instantanea(ws, 38)
    for k in s_ren['c']:
        s_ren['c'][k] = (s_ren['c'][k][0], None)
    est_enc = copy(s_enc[0]['c']['B'][0])       # celda naranja del encabezado
    est_txt = copy(s_ren['c']['B'][0])          # celda blanca con bordes (sin el gris de los precios)
    est_desc = copy(s_ren['c']['D'][0])

    # ---- Encabezado de la hoja -----------------------------------------
    ws['D4'] = G.mayus(d['id'] + ' · CATÁLOGO DE CONCEPTOS')
    ws['D7'] = G.fecha_larga(d.get('fecha', ''))
    ws['D7'].number_format = '@'
    ws['D8'] = G.mayus(d.get('ciudad', ''))
    ws['D9'] = G.mayus(d.get('cliente', ''))
    ws['D10'] = G.mayus(d.get('atencion', ''))
    ws['D11'] = G.mayus(d.get('descripcion', ''))

    # ---- Se borra todo de la fila 12 hacia abajo (notas, condiciones, tabla, totales) ----
    for m in list(ws.merged_cells.ranges):
        if m.max_row >= 12:
            ws.merged_cells.ranges.remove(m)
    for (rr, cc) in [k for k in ws._cells if k[0] >= 12]:
        ws._cells.pop((rr, cc), None)
    for rr in [k for k in ws.row_dimensions if k >= 12]:
        del ws.row_dimensions[rr]
    ws.row_dimensions[12].height = 18
    # el logo grande de la hoja 1 (va junto a las firmas) no aplica: se deja solo el águila
    ws._images = [im for im in ws._images if im.anchor._from.row < 10]

    for col, w in ANCHOS.items():
        ws.column_dimensions[col].width = w
        ws.column_dimensions[col].hidden = (w == 0)

    # ---- Renglones -------------------------------------------------------
    bloques = [b for b in (d.get('bloques') or []) if (b.get('partidas') or [])]
    filas = []
    for b in bloques:
        if len(bloques) > 1 or (b.get('nombre') or '').strip():
            filas.append({'tipo': 'rubro', 'texto': G.mayus(b.get('nombre') or ''), 'alto': G.ALTO_MIN})
        for p in b['partidas']:
            modelo = ' '.join(str(p.get('modelo') or '').split())
            mar, des = G.separar_marca(G.sin_modelo(p.get('descripcion', ''), modelo), p.get('marca', ''))
            r = {'tipo': 'partida', 'marca': G.mayus(mar), 'modelo': G.mayus(modelo), 'desc': G.mayus(des),
                 'cant': cantidad(p.get('cantidad')), 'un': G.mayus(p.get('unidad') or 'PZA')}
            r['alto'] = alto(r['marca'], r['modelo'], r['desc'])
            filas.append(r)

    # ---- Paginar (encabezado de la tabla en cada hoja; el águila y el título se repiten solos) ----
    alto_arriba = sum((ws.row_dimensions[r].height or 15) for r in range(2, FILA_TABLA))
    area1 = G.CAP_HOJA1 - alto_arriba - G.ALTO_ENCAB
    area_n = G.CAP_HOJA_N - G.ALTO_TITULOS - G.ALTO_ENCAB
    pend, paginas, area = list(filas), [], area1
    while pend:
        tomar, usado = [], 0.0
        while pend and usado + pend[0]['alto'] <= area:
            tomar.append(pend.pop(0))
            usado += tomar[-1]['alto']
        if not tomar:
            tomar.append(pend.pop(0))
        while pend and len(tomar) > 1 and tomar[-1]['tipo'] == 'rubro':     # sin rubros huérfanos al final de hoja
            pend.insert(0, tomar.pop())
        paginas.append(tomar)
        area = area_n
    if not paginas:
        paginas = [[]]

    def celda(ref, valor, estilo, centro=True):
        c = ws[ref]
        c._style = copy(estilo)
        c.value = valor
        if centro:
            c.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
        return c

    fila, n, saltos = FILA_TABLA, 0, []
    for i, pag in enumerate(paginas):
        h0 = fila
        for k in range(3):
            ws.row_dimensions[h0 + k].height = s_enc[k]['h']
            for col in 'ABCDEFGH':
                celda(f'{col}{h0 + k}', None, est_enc)
        for col, t in (('A', '#'), ('B', 'MARCA'), ('D', 'MODELO'), ('E', 'DESCRIPCIÓN'), ('F', 'CANT'), ('G', 'UN')):
            ws[f'{col}{h0}'] = t
        for rng in (f'A{h0}:A{h0 + 2}', f'B{h0}:C{h0 + 2}', f'D{h0}:D{h0 + 2}', f'E{h0}:E{h0 + 2}',
                    f'F{h0}:F{h0 + 2}', f'G{h0}:H{h0 + 2}'):
            ws.merge_cells(rng)
        fila += 3
        ini = fila
        for r in pag:
            ws.row_dimensions[fila].height = r['alto']
            for col in 'ABCDEFGH':
                celda(f'{col}{fila}', None, est_txt, centro=False)
            if r['tipo'] == 'rubro':
                c = celda(f'E{fila}', r['texto'], est_desc)
                G.linea_rubro(ws, fila, arriba=(fila == ini))
                c = ws[f'E{fila}']
                c.font = Font(name=c.font.name, size=c.font.size, bold=True, italic=True, color=c.font.color)
                c.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
            else:
                n += 1
                celda(f'A{fila}', n, est_txt).number_format = 'General'
                celda(f'B{fila}', r['marca'], est_txt)
                celda(f'D{fila}', r['modelo'], est_txt)
                c = celda(f'E{fila}', r['desc'], est_desc, centro=False)
                c.alignment = Alignment(horizontal='left', vertical='center', wrap_text=True)
                c = celda(f'F{fila}', r['cant'], est_txt)
                c.number_format = '#,##0.##'
                celda(f'G{fila}', r['un'], est_txt)
            ws.merge_cells(f'B{fila}:C{fila}')
            ws.merge_cells(f'G{fila}:H{fila}')
            fila += 1
        if i < len(paginas) - 1:
            saltos.append(fila - 1)

    ws.row_breaks.brk = []
    for s in saltos:
        ws.row_breaks.append(Break(id=s))
    G.poner_logos(ws, 1.0)
    ws.page_margins.left = 0.2362
    ws.page_margins.right = 0.2362
    ws.print_options.horizontalCentered = True
    ws.page_margins.bottom = 0.62
    ws.page_margins.header = 0.2
    ws.print_area = f'A2:H{max(fila - 1, FILA_TABLA + 2)}'
    wb.save(sys.argv[2])
    G.reparar_xlsx(sys.argv[2], G.LINEA_AZUL)
    print(json.dumps({'ok': True, 'archivo': sys.argv[2], 'partidas': n, 'hojas': len(paginas)}))


if __name__ == '__main__':
    main()
