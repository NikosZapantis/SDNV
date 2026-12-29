#!/usr/bin/env python3
"""races.py — the daily race on the home page (dashboard/static/home/races.json).

Each race is one ambulance trip to a hospital, simulated twice from the same seed:
without SDNV (baseline) and with it. The traffic is identical up to the dispatch,
so the difference in arrival time comes from priority alone. Seeds are used in
order and none is left out, also when priority saves nothing.

Usage:
  python3 tools/races.py             # after changing maps/athens.json or the simulation
"""

import json
import os
import statistics
import sys
from concurrent.futures import ProcessPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from sdnv import config                      # noqa: E402
from sdnv.netmodel import NetModel           # noqa: E402
from sdnv.runner import Runner               # noqa: E402
from sdnv.world import DT, World             # noqa: E402

OUT = os.path.join(ROOT, 'dashboard', 'static', 'home', 'races.json')
RACES, VEHICLES = 90, 30
WARMUP_S, SAMPLE_S, LIMIT_S = 30, 2, 1200


def path_ahead(v, height):
    """The route in front of the vehicle, as flat whole metres with y pointing down (like home_map.py)."""
    pts, walked = [v.edge.at(v.s)[:2]], 0.0
    for a, b in zip(v.edge.pts, v.edge.pts[1:]):
        walked += ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) ** 0.5
        if walked > v.s:
            pts.append(b)
    for e in v.route[1:]:
        pts += e.pts[1:]
    return [c for x, y in pts for c in (round(x), round(height - y))]


def trip(job):
    seed, scenario = job
    cfg = config.load({'scenario': scenario, 'seed': seed, 'vehicles': VEHICLES, 'emergency': 1, 'auto_dispatch': 0})
    world = World(cfg)
    net = NetModel(cfg)
    runner = Runner(world, net, lambda *_: None, cfg)
    runner._step(round(WARMUP_S / DT))
    start = [(o.id, round(o.x, 3), round(o.y, 3), round(o.v, 3)) for o in world.vehicles]
    amb = world.dispatch(world.vehicles[0].id)
    route, first, total = amb.route, amb.s, amb.mission['dist_m']
    path, dest = path_ahead(amb, world.map.size[1]), amb.mission['dest']
    dist, delay = [0], []
    while amb.mission is not None:
        runner._step(round(SAMPLE_S / DT))
        if amb.mission is None:
            break
        if amb.route is not route or world.t > LIMIT_S:
            sys.exit(f'races: seed {seed} ({scenario}) did not finish its route')
        dist.append(min(total, round(sum(e.length for e in route[:amb.ri]) + amb.s - first)))
        if net.kpi.get('em_latency_ms') is not None:
            delay.append(net.kpi['em_latency_ms'])
    done = world.missions[-1]
    return {'start': start, 'path': path, 'to': dest, 'm': total,
            'run': {'s': done['time_s'], 'red': done['red'], 'ms': round(statistics.mean(delay)),
                    'd': [b - a for a, b in zip(dist, dist[1:])]}}


def main():
    jobs = [(seed, sc) for seed in range(1, RACES + 1) for sc in ('baseline', 'sdnv')]
    with ProcessPoolExecutor(max(1, (os.cpu_count() or 2) // 2)) as pool:
        trips = list(pool.map(trip, jobs, chunksize=4))
    races = []
    for seed, base, sdnv in zip(range(1, RACES + 1), trips[::2], trips[1::2]):
        if any(base[k] != sdnv[k] for k in ('start', 'path', 'to', 'm')):
            sys.exit(f'races: seed {seed} did not start the same in both runs')
        name, _, rest = base['to'].partition(' - ')
        races.append({'to': f'{name} Hospital' if rest else name, 'm': base['m'], 'path': base['path'],
                      'runs': [base['run'], sdnv['run']]})
    with open(OUT, 'w', encoding='utf-8', newline='\n') as f:
        json.dump({'step': SAMPLE_S, 'vehicles': VEHICLES, 'races': races}, f, separators=(',', ':'))
    saved = sorted(r['runs'][0]['s'] - r['runs'][1]['s'] for r in races)
    print(f'{OUT}: {os.path.getsize(OUT) // 1024} KB, {len(races)} races, seconds saved: '
          f'{saved[0]:.0f} to {saved[-1]:.0f}, median {statistics.median(saved):.0f}')


if __name__ == '__main__':
    main()
