#!/usr/bin/env python3
"""home_map.py — small map file behind the home page hero (dashboard/static/home/athens-map.json).

Takes the roads and RSU positions of a testbed map, plus closed driving loops on
its real roads for one ambulance (hospital to hospital) and a few cars. Whole
metres, y pointing down (screen order).

Usage:
  python3 tools/home_map.py          # after changing maps/athens.json
"""

import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from sdnv import config                      # noqa: E402
from sdnv.world import World                 # noqa: E402

OUT = os.path.join(ROOT, 'dashboard', 'static', 'home', 'athens-map.json')
CARS = 14


def main():
    cfg = config.load({'scenario': 'sdnv'})
    w = World(cfg)
    m, height = w.map, w.map.size[1]

    def flat(pts):
        return [c for x, y in pts for c in (round(x), round(height - y))]

    def loop(stops):
        pts = []
        for a, b in zip(stops, stops[1:] + stops[:1]):
            for e in m.route(a, b):
                pts += e.pts[:-1]
        return flat(pts + [m.nodes[stops[0]]])

    roads, seen = {1: [], 2: [], 3: []}, set()
    for e in m.edges:
        key = (min(e.u, e.v), max(e.u, e.v), int(e.length))
        if key not in seen:
            seen.add(key)
            roads[max(1, min(3, e.rank))].append(flat(e.pts))
    hospitals = [p['node'] for p in m.pois if p['type'] == 'hospital']
    cars = [loop([w._random_node() for _ in range(3)]) for _ in range(CARS)]
    data = {'size': [round(m.size[0]), round(height)], 'range': cfg['rsu_range'], 'roads': roads,
            'rsus': [[round(r.x), round(height - r.y)] for r in w.rsus],
            'ambulance': loop(hospitals), 'cars': cars}
    with open(OUT, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(data, f, separators=(',', ':'))
    print(f'{OUT}: {os.path.getsize(OUT) // 1024} KB, {len(w.rsus)} RSUs, {len(cars)} cars')


if __name__ == '__main__':
    main()
