#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ORANGE DOMOTICS — Excel de cotización (claves SAT).  python3 generar-cotizacion-sat.py datos.json salida.xlsx"""
import json, sys
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side

UNIDADES = {'PZA': 'H87', 'PZ': 'H87', 'PIEZA': 'H87', 'PIEZAS': 'H87', 'H87': 'H87',
            'SERV': 'E48', 'SERVICIO': 'E48', 'SERVICIOS': 'E48', 'E48': 'E48',
            'LOTE': 'XLT', 'XLT': 'XLT', 'BOBINA': 'XBB', 'XBB': 'XBB',
            'MTS': 'LM', 'MT': 'LM', 'M': 'LM', 'METRO': 'LM', 'METROS': 'LM', 'LM': 'LM'}

d = json.load(open(sys.argv[1], encoding='utf-8'))
wb = Workbook(); ws = wb.active; ws.title = d['id'][:31]
ws['A1'] = ' · '.join([x for x in [d['id'], d.get('cliente', ''), d.get('descripcion', '')] if x])
ws['A1'].font = Font(bold=True, size=12)
lado = Side(style='thin', color='BBBBBB'); borde = Border(top=lado, bottom=lado, left=lado, right=lado)
amarillo = PatternFill('solid', fgColor='FFFF00')
for i, t in enumerate(['CANTIDAD', 'CLAVE PRODUCTO SAT', 'CLAVE UNIDAD', 'DESCRIPCIÓN', 'VALOR UNITARIO'], 1):
    c = ws.cell(3, i, t); c.font = Font(bold=True, color='FFFFFF'); c.fill = PatternFill('solid', fgColor='E8590C')
    c.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True); c.border = borde
r = 4
for p in d['partidas']:
    sat = str(p.get('claveSat') or '').strip()
    uni = str(p.get('claveUnidad') or '').strip().upper() or UNIDADES.get(str(p.get('unidad') or '').strip().upper().rstrip('.'), '')
    cant = p.get('cantidad') or 0
    vals = [int(cant) if float(cant).is_integer() else cant, sat, uni, p.get('descripcion') or '', p.get('precio') or 0]
    for i, v in enumerate(vals, 1):
        c = ws.cell(r, i, v); c.border = borde
        c.alignment = Alignment(horizontal='center' if i <= 3 else None, vertical='top', wrap_text=(i == 4))
    ws.cell(r, 2).number_format = '@'
    if not sat: ws.cell(r, 2).fill = amarillo
    if not uni: ws.cell(r, 3).fill = amarillo
    r += 1
for col, w in zip('ABCDE', [11, 20, 14, 62, 18]): ws.column_dimensions[col].width = w
ws.freeze_panes = 'A4'
wb.save(sys.argv[2])
