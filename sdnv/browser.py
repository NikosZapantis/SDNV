"""browser.py — the simulation inside the visitor's browser (public site, no server).

dashboard/static/browser/worker.js loads this package with Pyodide in a web worker,
calls turn() every 100 ms and passes messages on to the page. Same engine and same
messages as dashboard/app.py in sim mode; every visitor gets a simulation of their own.
"""

import json

from . import config
from .netmodel import NetModel
from .runner import Runner
from .world import World


class BrowserSim:
    def __init__(self, post):
        self.post, self.overrides, self.runner = post, {}, None

    def _emit(self, kind, data):
        self.post(kind, json.dumps(data))

    def start(self, overrides=None):
        if self.runner:
            self.overrides['speed'] = self.runner.speed
        self.overrides.update(overrides or {})
        cfg = config.load(self.overrides)
        self.runner = Runner(World(cfg), NetModel(cfg), self._emit, cfg)
        self.runner.start()

    def command(self, text):
        cmd = json.loads(text)
        if cmd.get('op') == 'restart':
            self.start(config.clean(cmd.get('config') or {}))
        else:
            self.runner.submit(cmd)

    def turn(self):
        self.runner.turn()
