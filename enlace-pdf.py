#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ORANGE DOMOTICS — Vuelve clic-able "OrangeDomotics.com" del pie de página de un PDF.   [enlace-pdf-v2]

  python3 enlace-pdf.py archivo.pdf [texto] [url]

SIN dependencias de Python: ubica el texto con pdftotext -bbox y agrega el enlace como una actualización
incremental del PDF (los bytes originales no se tocan). No cambia cómo se ve (sin azul ni subrayado).
Funciona con los PDF de LibreOffice (tabla de referencias clásica). Si algo no cuadra, el PDF queda intacto.
"""
import json
import os
import re
import subprocess
import sys
import tempfile

TEXTO = 'OrangeDomotics.com'
URL = 'https://www.orangedomotics.com'


def cajas(ruta, texto):
    out = subprocess.run(['pdftotext', '-bbox', ruta, '-'], capture_output=True, text=True, timeout=60).stdout
    hallazgos = []
    for i, m in enumerate(re.finditer(r'<page width="([\d.]+)" height="([\d.]+)">(.*?)</page>', out, re.S)):
        h = float(m.group(2))
        for w in re.finditer(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)</word>', m.group(3)):
            if w.group(5).strip().lower() == texto.lower():
                x0, y0, x1, y1 = (float(w.group(k)) for k in range(1, 5))
                hallazgos.append((i, x0 - 1, h - y1 - 1, x1 + 1, h - y0 + 1))
    return hallazgos


def cuerpo_objeto(datos, num):
    m = re.search(rb'(?<![\d])' + str(num).encode() + rb'\s+0\s+obj(.*?)endobj', datos, re.S)
    return m.group(1).strip() if m else None


def paginas(datos, raiz):
    """Números de objeto de las páginas, en orden."""
    def visita(n):
        b = cuerpo_objeto(datos, n)
        if b is None:
            raise ValueError('objeto %d no encontrado' % n)
        if re.search(rb'/Type\s*/Pages\b', b):
            kids = re.search(rb'/Kids\s*\[([^\]]*)\]', b)
            res = []
            for k in re.findall(rb'(\d+)\s+0\s+R', kids.group(1)):
                res += visita(int(k))
            return res
        return [n]
    b = cuerpo_objeto(datos, raiz)
    pg = re.search(rb'/Pages\s+(\d+)\s+0\s+R', b)
    return visita(int(pg.group(1)))


def enlazar(ruta, hallazgos, url):
    with open(ruta, 'rb') as f:
        datos = f.read()
    cola = datos[-2048:]
    if b'/XRef' in datos[-4096:] and b'trailer' not in cola:
        raise ValueError('PDF con tabla de referencias comprimida: no soportado')
    sx = re.findall(rb'startxref\s+(\d+)', cola)
    if not sx:
        raise ValueError('sin startxref')
    prev = int(sx[-1])
    tr = re.findall(rb'trailer\s*<<(.*?)>>\s*startxref', cola, re.S)
    if not tr:
        raise ValueError('sin trailer clásico')
    trailer = tr[-1]
    size = int(re.search(rb'/Size\s+(\d+)', trailer).group(1))
    raiz = int(re.search(rb'/Root\s+(\d+)\s+0\s+R', trailer).group(1))
    pags = paginas(datos, raiz)

    nuevos = []                                  # (num, bytes del objeto)
    por_pagina = {}
    for (i, x0, y0, x1, y1) in hallazgos:
        if i < len(pags):
            por_pagina.setdefault(i, []).append((x0, y0, x1, y1))
    sig = size
    uri = url.replace('\\', '\\\\').replace('(', '\\(').replace(')', '\\)')
    for i, rects in sorted(por_pagina.items()):
        n_pag = pags[i]
        cuerpo = cuerpo_objeto(datos, n_pag)
        refs = []
        for (x0, y0, x1, y1) in rects:
            nuevos.append((sig, ('<< /Type /Annot /Subtype /Link /Rect [%.2f %.2f %.2f %.2f] /Border [0 0 0] '
                                 '/A << /S /URI /URI (%s) >> >>' % (x0, y0, x1, y1, uri)).encode('latin-1')))
            refs.append('%d 0 R' % sig)
            sig += 1
        ex = re.search(rb'/Annots\s*\[([^\]]*)\]', cuerpo)
        if ex:
            nuevo = cuerpo[:ex.end(1)] + (' ' + ' '.join(refs)).encode() + cuerpo[ex.end(1):]
        elif re.search(rb'/Annots\b', cuerpo):
            continue                              # /Annots indirecto: no se toca esta hoja
        else:
            fin = cuerpo.rstrip()
            if not fin.endswith(b'>>'):
                continue
            nuevo = fin[:-2] + (' /Annots [' + ' '.join(refs) + '] >>').encode()
        nuevos.append((n_pag, nuevo))
    if not nuevos:
        raise ValueError('nada que enlazar')

    salida = bytearray(datos)
    if not salida.endswith(b'\n'):
        salida += b'\n'
    offs = {}
    for num, cuerpo in nuevos:
        offs[num] = len(salida)
        salida += ('%d 0 obj\n' % num).encode() + cuerpo + b'\nendobj\n'
    inicio_xref = len(salida)
    salida += b'xref\n'
    nums = sorted(offs)
    j = 0
    while j < len(nums):                          # subsecciones de números consecutivos
        k = j
        while k + 1 < len(nums) and nums[k + 1] == nums[k] + 1:
            k += 1
        salida += ('%d %d\n' % (nums[j], k - j + 1)).encode()
        for n in nums[j:k + 1]:
            salida += ('%010d 00000 n \n' % offs[n]).encode()
        j = k + 1
    extra = re.sub(rb'/(Size|Prev)\s+\d+', b'', trailer)
    salida += b'trailer\n<< /Size %d /Prev %d %s >>\nstartxref\n%d\n%%%%EOF\n' % (sig, prev, extra.strip(), inicio_xref)
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix='.pdf', dir=os.path.dirname(os.path.abspath(ruta)))
    tmp.write(bytes(salida))
    tmp.close()
    os.replace(tmp.name, ruta)
    return len(hallazgos)


def main():
    if len(sys.argv) < 2:
        print('uso: enlace-pdf.py archivo.pdf [texto] [url]', file=sys.stderr)
        sys.exit(1)
    ruta = sys.argv[1]
    texto = sys.argv[2] if len(sys.argv) > 2 else TEXTO
    url = sys.argv[3] if len(sys.argv) > 3 else URL
    try:
        h = cajas(ruta, texto)
        if not h:
            print(json.dumps({'ok': False, 'msg': 'no encontré el texto'}))
            return
        n = enlazar(ruta, h, url)
        print(json.dumps({'ok': True, 'msg': '%d enlaces' % n}))
    except Exception as e:
        print(json.dumps({'ok': False, 'msg': str(e)}))
        sys.exit(3)


if __name__ == '__main__':
    main()
