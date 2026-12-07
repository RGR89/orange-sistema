#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ORANGE DOMOTICS — Calibra el alto de las hojas de la cotización para ESTE servidor.   [calibrar-cotizacion-v1]

  python3 calibrar-cotizacion.py [carpeta-del-servidor]

Genera una cotización de prueba con tu plantilla, la convierte a PDF con LibreOffice, MIDE cuánto espacio queda entre
el contenido y el pie de página, y ajusta cot-calib.json hasta que quede:
    · hoja 1 (firmas / logo)                       ≈ 27 pt arriba del pie
    · última hoja (borde inferior de los totales)  ≈ 18 pt arriba del pie
Se repite hasta 6 veces. Necesita: python3 + Pillow, soffice, pdftotext, pdftoppm. No toca nada más que cot-calib.json.
"""
import json
import os
import re
import subprocess
import sys
import tempfile

OBJ_HOJA1 = 27.0
OBJ_ULT = 18.0
base = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else '.')
GEN = os.path.join(base, 'generar-cotizacion.py')
PLANT = os.path.join(base, 'plantilla-cotizacion.xlsx')
CAL = os.path.join(base, 'cot-calib.json')
PIE = {'septiembre', 'colonia', 'nuevo', 'león', 'orangedomotics.com', 'ote.', 'méxico,'}


def run(cmd, **kw):
    return subprocess.run(cmd, capture_output=True, text=True, timeout=180, **kw)


def palabras(pdf):
    out = run(['pdftotext', '-bbox', pdf, '-']).stdout
    pags = []
    for m in re.finditer(r'<page width="([\d.]+)" height="([\d.]+)">(.*?)</page>', out, re.S):
        ws = [(w.group(5).strip(), float(w.group(2)), float(w.group(4))) for w in
              re.finditer(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)</word>', m.group(3))]
        pags.append((float(m.group(2)), ws))
    return pags


def hueco(pdf, pag, ws):
    """Puntos entre el contenido más bajo y la primera línea del pie."""
    from PIL import Image
    tops = [y0 for t, y0, y1 in ws if t.lower() in PIE and y0 > 600]
    if not tops:
        return None
    pie_top = min(tops)
    pref = os.path.join(tempfile.gettempdir(), 'calib-pag-%d' % os.getpid())
    run(['pdftoppm', '-r', '144', '-gray', '-png', '-f', str(pag), '-l', str(pag), pdf, pref])
    arch = [f for f in os.listdir(tempfile.gettempdir()) if f.startswith(os.path.basename(pref))]
    ruta = os.path.join(tempfile.gettempdir(), sorted(arch)[0])
    im = Image.open(ruta).convert('L')
    os.unlink(ruta)
    corte = int(pie_top * 2) - 3
    bb = im.crop((0, 0, im.width, corte)).point(lambda v: 255 if v < 200 else 0).getbbox()
    if not bb:
        return None
    return pie_top - bb[3] / 2.0


def main():
    for f in (GEN, PLANT):
        if not os.path.exists(f):
            print(json.dumps({'ok': False, 'msg': 'falta ' + f}))
            sys.exit(2)
    import openpyxl
    tmp = tempfile.mkdtemp(prefix='calib-cot-')
    datos = {'id': 'COT-PRUEBA', 'fecha': '2026-10-21', 'ciudad': 'Monterrey, N.L.', 'cliente': 'Cliente de prueba',
             'atencion': 'Atención', 'descripcion': 'Calibración', 'ivaPct': 16, 'plantilla': PLANT,
             'condiciones': {'moneda': 'Moneda Nacional', 'codigoMoneda': 'MXN', 'condComerciales': 'Prueba',
                             'vigencia': '15 días', 'tiempoEntrega': '5 días', 'instalacion': 'Incluida', 'jornada': 'Hábiles',
                             'garantia': '1 año', 'entrega': 'En sitio', 'elaboro': 'x', 'reviso': 'x', 'correo': 'x@x.com', 'puesto': 'x'},
             'notas': 'Nota de prueba',
             'bloques': [{'nombre': 'CCTV', 'partidas': [{'marca': 'Dahua', 'modelo': 'X', 'descripcion': 'Camara de prueba',
                                                         'unidad': 'pza', 'cantidad': 1, 'precio': 10}]}]}
    dj = os.path.join(tmp, 'd.json')
    json.dump(datos, open(dj, 'w'))
    cal = {}
    if os.path.exists(CAL):
        try:
            cal = json.load(open(CAL))
        except Exception:
            cal = {}
    cap1, capn = float(cal.get('cap1', 1186.0)), float(cal.get('capn', 1134.0))
    mejor, info = None, {}
    for it in range(6):
        json.dump({'cap1': cap1, 'capn': capn}, open(CAL, 'w'))
        xl = os.path.join(tmp, 'c.xlsx')
        r = run(['python3', GEN, dj, xl])
        if r.returncode != 0:
            print(json.dumps({'ok': False, 'msg': 'generador: ' + r.stderr[-300:]}))
            sys.exit(3)
        run(['soffice', '-env:UserInstallation=file://' + os.path.join(tmp, 'lo'), '--headless', '--convert-to', 'pdf', '--outdir', tmp, xl])
        pdf = os.path.join(tmp, 'c.pdf')
        if not os.path.exists(pdf):
            print(json.dumps({'ok': False, 'msg': 'LibreOffice no generó el PDF'}))
            sys.exit(4)
        pags = palabras(pdf)
        if len(pags) != 2:                      # se desbordó: se baja y se reintenta
            cap1 -= 20
            capn -= 20
            continue
        # escala impresa: distancia entre las etiquetas FECHA (fila 7) y PUESTO (fila 30) de la hoja 1
        ws1 = pags[0][1]
        y = {t: (a + b) / 2 for t, a, b in ws1 if t in ('FECHA', 'PUESTO')}
        wb = openpyxl.load_workbook(xl)
        sh = wb.worksheets[0]
        alt = lambda r_: (sh.row_dimensions[r_].height or 15)
        dsheet = sum(alt(r_) for r_ in range(7, 30)) - alt(7) / 2 + alt(30) / 2
        s = (y['PUESTO'] - y['FECHA']) / dsheet if len(y) == 2 and dsheet else 0.6
        g1 = hueco(pdf, 1, pags[0][1])
        g2 = hueco(pdf, 2, pags[1][1])
        info = {'cap1': round(cap1, 2), 'capn': round(capn, 2), 'escala': round(s, 4), 'hueco_hoja1_pt': g1 and round(g1, 1),
                'hueco_ultima_pt': g2 and round(g2, 1)}
        if g1 is None or g2 is None:
            break
        e1, e2 = g1 - OBJ_HOJA1, g2 - OBJ_ULT
        mejor = dict(info)
        if abs(e1) <= 1.5 and abs(e2) <= 1.5:
            break
        cap1 += max(-150, min(150, e1 / s))
        capn += max(-150, min(150, e2 / s))
    if mejor is None:
        print(json.dumps({'ok': False, 'msg': 'no pude medir; se dejaron valores por omisión'}))
        if os.path.exists(CAL):
            os.unlink(CAL)
        sys.exit(5)
    json.dump({'cap1': mejor['cap1'], 'capn': mejor['capn']}, open(CAL, 'w'))
    print(json.dumps({'ok': True, **mejor}))


if __name__ == '__main__':
    main()
