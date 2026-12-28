#!/usr/bin/env python3
"""build_site.py — build the public site (static files only) into dist/ for Firebase Hosting.

  dist/             dashboard/static/, where the dashboard loads browser/io.js instead of Socket.IO
  dist/engine.zip   the simulation itself (sdnv/ and the map), run in the browser by browser/worker.js

Standard library only. Usage:
  python3 tools/build_site.py
"""

import glob
import os
import shutil
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIC, DIST = os.path.join(ROOT, 'dashboard', 'static'), os.path.join(ROOT, 'dist')
SOCKETIO = '<script src="https://cdnjs.cloudflare.com/ajax/libs/socket.io/4.7.5/socket.io.min.js"></script>'
ENGINE = ['maps/athens.json'] + [f'sdnv/{m}.py' for m in
                                 ('__init__', 'browser', 'config', 'netmodel', 'priority', 'runner', 'world')]


def main():
    shutil.rmtree(DIST, ignore_errors=True)
    shutil.copytree(STATIC, DIST)

    page = os.path.join(DIST, 'dashboard.html')
    with open(page, encoding='utf-8') as f:
        html = f.read()
    if html.count(SOCKETIO) != 1:
        sys.exit('build_site: the Socket.IO script tag in dashboard.html changed, update SOCKETIO here')
    with open(page, 'w', encoding='utf-8', newline='\n') as f:
        f.write(html.replace(SOCKETIO, '<script src="/browser/io.js"></script>'))

    with zipfile.ZipFile(os.path.join(DIST, 'engine.zip'), 'w', zipfile.ZIP_DEFLATED) as z:
        for name in ENGINE:
            z.write(os.path.join(ROOT, *name.split('/')), name)

    files = [p for p in glob.glob(os.path.join(DIST, '**', '*'), recursive=True) if os.path.isfile(p)]
    print(f'dist/: {len(files)} files, {sum(map(os.path.getsize, files)) / 1024:.0f} KB')


if __name__ == '__main__':
    main()
