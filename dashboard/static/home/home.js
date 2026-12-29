'use strict';
/* Home page: the living map behind the hero and the beacon demo.
   Both use the testbed's real numbers: 1 and 10 beacons/s, grant at 5, release below 3 (sdnv/config.py). */

const $ = (s) => document.querySelector(s);
const still = matchMedia('(prefers-reduced-motion: reduce)');
const NORMAL_HZ = 1, EV_HZ = 10, GRANT_HZ = 5, RELEASE_HZ = 3, POLL_MS = 200, WINDOW_MS = 1000;

/** Call frame(now, dt) on every animation frame while `el` is on screen. */
function whileVisible(el, frame) {
  let id = 0, last = 0;
  const loop = (now) => { frame(now, Math.min(100, now - last)); last = now; id = requestAnimationFrame(loop); };
  new IntersectionObserver(([e]) => {
    cancelAnimationFrame(id);
    if (e.isIntersecting) { last = performance.now(); id = requestAnimationFrame(loop); }
  }).observe(el);
}

/** The palette of home.css as plain values, for the canvases. */
function themeColors() {
  const css = getComputedStyle(document.documentElement);
  return Object.fromEntries(['road', 'net', 'em', 'em-ink', 'ink', 'ink-2', 'paper', 'surface'].map((n) => [n, css.getPropertyValue('--' + n).trim()]));
}

/** Stroke the street map; `px` is one screen pixel in map metres. */
function strokeRoads(c, roads, color, px) {
  c.strokeStyle = color; c.lineJoin = c.lineCap = 'round';
  for (const [rank, lines] of Object.entries(roads)) {
    c.lineWidth = [0, 1.3, 2, 3.2][rank] * px;
    c.globalAlpha = [0, .6, .8, 1][rank];
    c.beginPath();
    for (const l of lines) { c.moveTo(l[0], l[1]); for (let i = 2; i < l.length; i += 2) c.lineTo(l[i], l[i + 1]); }
    c.stroke();
  }
}

const mapFile = fetch('/home/athens-map.json').then((r) => r.json());

// ── hero map ───────────────────────────────────────────────────────────────
async function heroMap() {
  const cv = $('#heroMap'), ctx = cv.getContext('2d');
  const m = await mapFile;
  const [mw, mh] = m.size;

  // a closed loop of points → position and heading at any distance along it
  const track = (flat, speed, hz, start) => {
    const p = [], cum = [0];
    for (let i = 0; i < flat.length; i += 2) p.push([flat[i], flat[i + 1]]);
    for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
    const len = cum[cum.length - 1];
    return { hz, speed, d: start * len, seg: 0, at(d) {
      d = ((d % len) + len) % len;
      let i = this.seg < cum.length - 1 && cum[this.seg] <= d ? this.seg : 0;
      while (i < cum.length - 2 && cum[i + 1] <= d) i++;
      this.seg = i;
      const k = (d - cum[i]) / (cum[i + 1] - cum[i] || 1), [a, b] = [p[i], p[i + 1]];
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    } };
  };
  const amb = track(m.ambulance, 42, EV_HZ, 0.24);                   // metres per second, faster than life; starts beside the text
  const cars = m.cars.map((c, i) => track(c, 24 + (i % 4) * 3, NORMAL_HZ, (i * 0.37) % 1));
  const glow = m.rsus.map(() => 0);

  let W, H, dpr, scale, roads, color;
  function layout() {
    dpr = Math.min(2, devicePixelRatio || 1);
    W = cv.clientWidth; H = cv.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    scale = Math.max(W / mw, H / mh) * 1.04;
    color = themeColors();
    roads = document.createElement('canvas');
    roads.width = mw * scale * dpr; roads.height = mh * scale * dpr;
    const r = roads.getContext('2d');
    r.scale(scale * dpr, scale * dpr);
    strokeRoads(r, m.roads, color.road, 1 / scale);
  }

  // keep the ambulance in view where the screen shows only part of the map (phones)
  const pan = (view, size, pos) => (view / size > 0.75 ? (view - size) / 2 : Math.min(0, Math.max(view - size, view / 2 - pos)));

  function draw(now, dt) {
    amb.d += amb.speed * dt / 1000;
    const [ax, ay] = amb.at(amb.d);
    const ox = pan(W, mw * scale, ax * scale), oy = pan(H, mh * scale, ay * scale);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(roads, ox, oy, mw * scale, mh * scale);
    const X = (x) => ox + x * scale, Y = (y) => oy + y * scale;
    const disc = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); };

    // roadside units; the one serving the ambulance turns red, as on the dashboard
    let serving = -1, best = m.range;
    m.rsus.forEach(([x, y], i) => { const d = Math.hypot(x - ax, y - ay); if (d <= best) { best = d; serving = i; } });
    m.rsus.forEach(([x, y], i) => {
      glow[i] += ((i === serving) - glow[i]) * Math.min(1, dt / 250);
      disc(X(x), Y(y), m.range * scale);
      ctx.strokeStyle = color.net; ctx.lineWidth = 1; ctx.globalAlpha = .22 * (1 - glow[i]); ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle = color.em;
      ctx.globalAlpha = .1 * glow[i]; ctx.fill();
      ctx.globalAlpha = .55 * glow[i]; ctx.stroke();
      ctx.globalAlpha = 1; ctx.fillStyle = glow[i] > .5 ? color.em : color.net;
      disc(X(x), Y(y), 3.5); ctx.fill();
    });

    // every ring is one beacon leaving a vehicle
    const vehicle = (v, x, y, col, r) => {
      ctx.strokeStyle = col; ctx.lineWidth = 1.4;
      const phase = still.matches ? .5 : (now / 1000 * v.hz + v.speed) % 1;
      for (let k = 0; k < v.hz; k++) {
        const age = (k + phase) / v.hz;
        ctx.globalAlpha = .7 * (1 - age);
        disc(X(x), Y(y), r + 34 * age); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      disc(X(x), Y(y), r + 2); ctx.fillStyle = color.paper; ctx.fill();
      disc(X(x), Y(y), r); ctx.fillStyle = col; ctx.fill();
    };
    for (const c of cars) { c.d += c.speed * dt / 1000; vehicle(c, ...c.at(c.d), color['ink-2'], 3.5); }
    vehicle(amb, ax, ay, color.em, 7);
  }

  layout();
  const relayout = () => { layout(); draw(performance.now(), 0); };
  addEventListener('resize', relayout);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', relayout);
  if (still.matches) { glow.fill(0); draw(0, 1e4); } else whileVisible(cv, draw);
}

// ── beacon demo: same rule as sdnv/priority.py ─────────────────────────────
function beaconDemo() {
  const box = $('#demo'), wire = $('#wire'), slider = $('#rate');
  const TRAVEL_MS = 900;
  let hz = NORMAL_HZ, acc = 0, poll = 0, granted = false, arrivals = [];

  function setRate(v) {
    hz = Number(v);
    slider.value = hz;
    $('#sent').textContent = hz;
    box.classList.toggle('fast', hz >= GRANT_HZ);
    document.querySelectorAll('.ends button').forEach((b) => b.setAttribute('aria-pressed', Number(b.dataset.rate) === hz));
  }

  function send(at) {
    arrivals.push(at + TRAVEL_MS);
    if (still.matches) return;
    const dot = document.createElement('i');
    wire.append(dot);
    dot.animate([{ transform: 'none' }, { transform: `translateX(${wire.clientWidth - 12}px)` }], TRAVEL_MS).onfinish = () => dot.remove();
  }

  function decide(now) {
    arrivals = arrivals.filter((t) => t > now - WINDOW_MS);
    const got = arrivals.filter((t) => t <= now).length;
    $('#got').textContent = got;
    $('#bar').style.width = `${Math.min(100, got * 10)}%`;
    const was = granted;
    granted = got >= (granted ? RELEASE_HZ : GRANT_HZ);
    if (granted) $('#linkLabel').textContent = `priority ${100 + 10 * got}`;
    if (granted === was) return;
    box.classList.toggle('granted', granted);
    $('#verdict').textContent = granted ? 'Priority granted: this vehicle goes first' : 'Best effort, like every other car';
    if (!granted) $('#linkLabel').textContent = 'best effort';
  }

  slider.addEventListener('input', () => setRate(slider.value));
  document.querySelectorAll('.ends button').forEach((b) => b.addEventListener('click', () => setRate(b.dataset.rate)));
  setRate(NORMAL_HZ);
  whileVisible(box, (now, dt) => {
    acc += hz * dt / 1000;
    while (acc >= 1) { acc -= 1; send(now - acc / hz * 1000); }
    poll += dt;
    if (poll >= POLL_MS) { poll %= POLL_MS; decide(now); }
  });
}

// the top bar gets a background once the page moves under it
const topBar = () => $('.top').classList.toggle('moved', scrollY > 8);
addEventListener('scroll', topBar, { passive: true });

topBar();
beaconDemo();
heroMap();
