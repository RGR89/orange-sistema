#!/bin/bash
cd /root/orange-local
mkdir -p fotos/REP-0164 && mv -n "fotos/REP-0158/1.jpg" "fotos/REP-0164/1.jpg"
mkdir -p fotos/REP-0164 && mv -n "fotos/REP-0158/2.jpg" "fotos/REP-0164/2.jpg"
[ -f pdfs/REP-0158.pdf ] && cp -n pdfs/REP-0158.pdf pdfs/REP-0164.pdf
mkdir -p fotos/REP-0165 && mv -n "fotos/REP-0159/1.jpg" "fotos/REP-0165/1.jpg"
mkdir -p fotos/REP-0165 && mv -n "fotos/REP-0159/2.jpg" "fotos/REP-0165/2.jpg"
[ -f pdfs/REP-0159.pdf ] && cp -n pdfs/REP-0159.pdf pdfs/REP-0165.pdf
