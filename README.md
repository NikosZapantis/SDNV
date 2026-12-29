# SDNV Live Testbed (work in progress)

**Live site: <https://sdnv.web.app>** (home page and dashboard; the simulation runs in your browser)

A live map of software-defined networked vehicles. It merges two earlier projects:

- **[sdnv-mininet-project](https://github.com/mxevgenis/sdnv-mininet-project)** by Michael Xevgenis, the first version of SDNV: the Mininet-WiFi testbed. RSU access points, a Ryu controller that prioritises emergency traffic, vehicle-side `tc` policies (baseline vs SDNV) and the KPIs (latency, throughput, suppression, policy reaction time, EMAPT).
- **[Software-Defined-Vehicles-Mininet-MQTT](https://github.com/NikosZapantis/Software-Defined-Vehicles-Mininet-MQTT)** by Nikolaos Zapantis: the Flask + Socket.IO dashboard, the in-vehicle MQTT agents and the EV battery model.

The goal is one dashboard with a real OpenStreetMap map. Vehicles drive on real roads, RSUs cover the area, and emergency vehicles get priority both on the road and in the network.

## People

- **[Nikolaos Zapantis](https://nikos-zapantis.web.app/)**, main contributor: this testbed, the priority from packet frequency, the dashboard and the website.
- **[Eirini Liotou](https://eliotou.dit.people.hua.gr/)**, Assistant Professor at Harokopio University of Athens: main idea and contributor.
- **[Michael Xevgenis](https://www.linkedin.com/in/michael-xevgenis-4b85659a/)**: author of the first SDNV version.

## Status

| Part | State |
|---|---|
| OSM map builder (`tools/fetch_map.py`) and bundled map of central Athens (`maps/athens.json`) | done |
| World engine: roads, car-following, RSUs, signals, priority logic (`sdnv/world.py`) | done |
| Network model for simulation mode (`sdnv/netmodel.py`) | done |
| Priority from beacon frequency (`sdnv/priority.py`) | done (sim; same classifier planned for Ryu) |
| Real-time runner and orchestrator↔dashboard link (`sdnv/runner.py`, `sdnv/hub.py`) | done |
| Public site without a server: the simulation in the browser (`sdnv/browser.py`, `dashboard/static/browser/`) | done |
| Headless baseline-vs-SDNV sweep (`sdnv/batch.py`) | done |
| Dashboard: Leaflet map, KPIs, latency chart, controls, config panel (`dashboard/`) | done (sim; emu relay ready) |
| Home page: the idea, the daily race, how the testbed works, the people (`dashboard/static/index.html`, `home/`) | done |
| `run.sh` (`sim \| stop \| batch`) / `install.sh` (dashboard venv) | done |
| Ryu controller, vehicle `tc` policy script, in-vehicle MQTT agent | next |
| Emulation orchestrator (Mininet-WiFi driven by the world engine), `run.sh emu` | next |

## How it fits together

```
                 ┌────────────── sdnv/world.py (single source of truth) ──────────────┐
                 │ OSM road graph · IDM car-following · RSU coverage & handover        │
                 │ signals + emergency pre-emption · V2I yielding · ECM per RSU cell   │
                 └───────────────┬───────────────────────────────┬────────────────────┘
          sim mode (no root)     │                               │  emu mode (root, Mininet-WiFi)
     sdnv/netmodel.py (modelled) │                               │  orchestrator → station positions,
                                 ▼                               ▼  tc policies, Ryu ECM rules (measured)
                       sdnv/runner.py ── frames / stats / events ──► dashboard (Flask + Socket.IO)
                                                    (emu: via sdnv/hub.py TCP JSON-lines)
```

The same world engine drives both modes, so the map behaves the same way in each:

- **sim mode** runs anywhere (WSL, laptop) with network KPIs from an analytical model. They're flagged `modeled`.
- **emu mode** mirrors each vehicle onto a Mininet-WiFi station, so association, `tc` policies and traffic are real and the KPIs are measured.

## Priority from packet frequency (`sdnv/priority.py`)

The network is never told that a vehicle is an emergency vehicle. It works it out from how often the vehicle sends:

1. **Vehicle:** every vehicle sends the same awareness beacon (UDP/5005), normally 1 per second. A dispatched ambulance or police car sends 10 per second. An idle one sends 1, like a car.
2. **RSU:** counts the beacons it receives from each source. Beacons lost in a congested cell are not counted.
3. **Controller:** polls the counters every 0.2 s and computes each source's rate over a 1 s window. At 5/s or more it grants priority and installs a flow whose OpenFlow priority follows the rate (5/s → 150, 10/s → 200). Below 3/s it releases it. Counters are summed over all RSUs, so priority survives a handover.

Priority therefore arrives a moment after the dispatch (0.4 to 0.6 s on average, longer in a congested cell) and ends by itself when the vehicle slows its beacons down. To see that frequency is what decides, run the SDNV scenario with a dispatched EV that keeps the normal rate. It gets no priority, and the results equal the baseline:

```bash
SDNV_BEACON_EV_HZ=1 ./run.sh batch --scenarios sdnv --vehicles 30
```

| Variable | Default | Meaning |
|---|---|---|
| `SDNV_BEACON_HZ` / `SDNV_BEACON_EV_HZ` | 1 / 10 | beacons per second: normal / dispatched EV |
| `SDNV_PRIO_ON_HZ` / `SDNV_PRIO_OFF_HZ` | 5 / 3 | measured rate that grants / releases priority |
| `SDNV_BEACON_WINDOW` / `SDNV_STATS_POLL` | 1.0 / 0.2 | measurement window / controller poll interval (s) |

The normal rate, the EV rate and the grant threshold are also in the dashboard's **Config** panel. The **Controller** tab lists the sent and measured rate of every vehicle.

Limitation: rate is the only criterion, so any vehicle that sends fast enough would get network priority. A real deployment would also authenticate the sender.

## RSU priority logic (`sdnv/world.py`)

**SDNV scenario**, for vehicles the controller has granted priority:

- **ECM (Emergency Control Mode):** an RSU serving a granted vehicle gives it the high-priority policy. Every other vehicle in that cell becomes a throttled helper (the sdnv-mininet v6 logic, applied per cell).
- **Signal pre-emption:** signals on the EV's route within range switch to green for its approach and hold until it passes. If two EVs want the same signal, the higher measured beacon rate wins. RSUs are connected over the backhaul, so this also works at major junctions that have no RSU.
- **V2I yielding:** vehicles in coverage ahead of the EV are alerted early, slow down and pull over.

**Baseline scenario:** EVs send the same fast beacons, but no controller acts on them. Flat policies, fixed signal cycles, and only siren-range awareness (short range, delayed reaction).

## What runs today

The `sdnv/` core is pure Python 3.8+ standard library (no root). The dashboard needs Flask + Flask-SocketIO in a venv (`SDNV_VENV`, default `~/sdv-venv`).

```bash
# Live dashboard in simulation mode (background) → prints the URL, logs in logs/dashboard.log
./install.sh
./run.sh sim                      # extra flags pass through: --vehicles 40 --rsus 12 --speed 2 --scenario baseline
./run.sh stop                     # on Windows run these scripts in Git Bash or WSL

# Baseline vs SDNV sweep (simulation, ≈300× real time) → results/batch_<ts>_{runs,summary}.csv
./run.sh batch --vehicles 10,20,30 --runs 5 --duration 900

# Build a map for another area from OpenStreetMap (bbox = S,W,N,E)
python3 tools/fetch_map.py --bbox 37.9705,23.7220,37.9875,23.7520 \
    --name "Athens — Omonia / Syntagma / Evangelismos" --out maps/athens.json
```

The bundled map covers about 2.6 × 1.9 km with 313 junctions, 38 km of directed roads and 5 hospitals. With the defaults it gets 10 RSUs at 400 m range (about 91% road coverage) and 35 signals.

The home page is at `/` and the dashboard at `/dashboard`. The map behind the home page comes from `maps/athens.json`; rebuild it with `python3 tools/home_map.py` after changing the map.

**Daily race:** the home page shows one ambulance trip per day, run twice from the same traffic (baseline and SDNV), and visitors guess the seconds saved. `python3 tools/races.py` records the 90 trips in `home/races.json` (about half a minute). Run it again after changing the map or the simulation. Seeds 1 to 90 are used in order, with none left out. Scores stay in the visitor's browser.

The server listens on `SDNV_DASH_PORT` (7000) and moves to the next free port if it's taken. On macOS the AirPlay Receiver holds 7000, so it usually ends up on 7001. In the browser you can switch Baseline/SDNV live, dispatch or recall EVs, add vehicles, change the sim speed, click a vehicle to follow it, and restart with a new fleet/RSU layout from **Config**. `--mode emu` attaches the same page to a running orchestrator through `sdnv/hub.py`.

Parameters are environment variables with defaults in `sdnv/config.py` (for example `SDNV_NUM_VEHICLES`, `SDNV_NUM_RSUS`, `SDNV_RSU_RANGE`, `SDNV_SCENARIO`, `EMERGENCY_RATE`, `SDNV_BG_MBIT`, `SDNV_HELPER_TCP_LIMIT_TOTAL_MBIT`). They mirror `params_scale_v6.env` from sdnv-mininet-project.

## Public site (Firebase Hosting)

Firebase Hosting serves files only, so there is no Flask on the public site. `tools/build_site.py` builds `dist/` from `dashboard/static/` and packs `sdnv/` and the map into `engine.zip`. In the browser, `browser/worker.js` runs that same Python code with [Pyodide](https://pyodide.org) in a web worker, and `browser/io.js` takes the place of Socket.IO. Every visitor gets a simulation of their own. The first visit downloads about 6 MB from a CDN.

**Deploy:** GitHub → **Actions → Deploy to Firebase Hosting → Run workflow**. It never runs by itself.

The site is `sdnv` in the free (Spark) Firebase project `sdnv-testbed`. The workflow signs in with the `FIREBASE_SERVICE_ACCOUNT` repository secret: the JSON key of a service account that can only deploy (roles: Firebase Hosting Admin, Service Usage Consumer, API Keys Viewer, Cloud Run Viewer).

From your computer:

```bash
python3 tools/build_site.py
firebase emulators:start --only hosting       # preview at http://127.0.0.1:5000
firebase deploy --only hosting
```

## Next steps

1. `controller/sdnv_controller.py`: install one beacon-counting flow per source (UDP/5005) proactively, poll it with OpenFlow flow statistics and feed `RateClassifier` from `sdnv/priority.py`. Count only at the RSU where the beacon enters, or it is counted once per switch. Don't rely on `packet_in`: in sdnv-mininet-project IPv4 already matches the priority-1 NORMAL rule, so those packets never reach the controller. Also: per-EV ECM rules with OVS queue tagging, flow statistics, and the REST API from the MQTT project.
2. `vehicle/policy.sh`: the baseline, background, SDNV emergency and helper profiles as one atomic `tc -batch` per change.
3. `vehicle/sdv_agent.py`: beacons at the rate given by `World.beacon_hz()`, MQTT telemetry, RTT probes on the HP (5003) and BE (5004) ports, and an EMAPT burst on UDP/6000.
4. `emulator/`: the orchestrator plus the Mininet-WiFi backend (positions, handover, policies, iperf measurements), feeding the dashboard over `sdnv/hub.py`.
5. `run.sh emu` and the Linux emulation prerequisites in `install.sh` (Mininet-WiFi, Open vSwitch, Ryu, mosquitto).

## Map data

© OpenStreetMap contributors, ODbL.
