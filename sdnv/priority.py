"""priority.py — how the network discovers who needs priority: by packet frequency.

No vehicle is declared "emergency" to the network. Every vehicle sends the same
awareness beacon (UDP, PORTS['beacon']); a dispatched ambulance or police car
just sends it more often (`beacon_ev_hz` instead of `beacon_hz`):

  vehicle     sends beacons at its current rate; some are lost in a congested cell
  RSU switch  counts the beacons it receives per source (flow packet counters)
  controller  polls the counters, computes each source's rate over a sliding window
              and grants priority at `prio_on_hz`, releasing it below `prio_off_hz`

The counters are summed over all RSUs, so a grant survives a handover: that needs
the controller's network-wide view, a single RSU would have to start over.

Transport-agnostic: NetModel feeds it modelled counters in sim mode, the Ryu
controller can feed it OpenFlow flow statistics in emu mode.
"""

import collections


def flow_priority(rate_hz):
    """OpenFlow priority of a granted source: grows with its measured rate (5/s → 150, 10/s → 200)."""
    return 100 + round(10 * rate_hz)


class RateClassifier:
    def __init__(self, cfg):
        self.window, self.on_hz, self.off_hz = cfg['beacon_window'], cfg['prio_on_hz'], cfg['prio_off_hz']
        self.hist = {}               # source → deque of (time, cumulative packets), one per poll
        self.rates = {}              # source → measured beacons/s
        self.grants = {}             # the prioritised subset of `rates`

    def poll(self, t, counters, active=True):
        """One statistics poll: {source: cumulative beacons received} → {granted source: rate}.

        `active=False` (baseline: no SDN controller) keeps measuring but grants nothing."""
        for src, count in counters.items():
            h = self.hist.setdefault(src, collections.deque())
            h.append((t, count))
            while len(h) > 1 and h[1][0] <= t - self.window + 1e-6:
                h.popleft()
            # never divide by less than a full window: one packet right after start-up is not a high rate
            self.rates[src] = (count - h[0][1]) / max(self.window, t - h[0][0])
        self.grants = {src: rate for src, rate in self.rates.items()
                       if rate >= (self.off_hz if src in self.grants else self.on_hz)} if active else {}
        return self.grants
