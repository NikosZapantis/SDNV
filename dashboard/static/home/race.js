'use strict';
/* Today's race: one recorded ambulance trip, without and with SDNV (home/races.json, made by tools/races.py).
   Everyone gets the same race on the same date. The score stays in this browser. Uses the helpers in home.js. */

(async () => {
  const SHOW_S = 15;                                     // a whole race plays in about this many seconds
  const box = $('#race'), cv = $('#raceMap'), ctx = cv.getContext('2d'), slider = $('#guess');
  const [m, { step, races }] = await Promise.all([mapFile, fetch('/home/races.json').then((r) => r.json())]);
  const day = Math.floor((Date.now() - new Date().getTimezoneOffset() * 6e4) / 864e5);
  const saved = (race) => Math.round(race.runs[0].s - race.runs[1].s);
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  slider.max = Math.ceil(Math.max(...races.map(saved)) / 10) * 10;

  // ── score, kept in this browser only ──
  const KEY = 'sdnv-race';
  let score = { last: 0, streak: 0, played: 0, off: 0, guess: 0 };
  try { score = { ...score, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { /* storage blocked: play without a score */ }
  const streak = () => (score.last >= day - 1 ? score.streak : 0);
  function showScore() {
    $('#raceScore').hidden = !score.played;
    $('#scoreStreak').textContent = plural(streak(), 'day');
    $('#scorePlayed').textContent = score.played;
    $('#scoreOff').textContent = `${(score.off / Math.max(1, score.played)).toFixed(0)} s`;
    $('#heroRace').textContent = score.last === day ? 'See today’s race again' : streak() > 1 ? `Today’s race, day ${streak() + 1}` : 'Play today’s race';
  }

  // ── one race ──
  const lanes = [$('#laneWithout'), $('#laneWith')];
  let race, today, runs, path, cum, t = 0, end = 0, state = '', view;

  function load(index, isToday) {
    race = races[index]; today = isToday; t = 0;
    path = []; cum = [0];
    for (let i = 0; i < race.path.length; i += 2) path.push([race.path[i], race.path[i + 1]]);
    for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
    runs = race.runs.map((r) => { let d = 0; return { ...r, at: [0, ...r.d.map((x) => (d += x))] }; });
    end = Math.max(...runs.map((r) => r.s));
    const date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
    $('#raceTrip').innerHTML = '<b></b> <span></span>';
    $('#raceTrip b').textContent = today ? date : 'Extra race';
    $('#raceTrip span').textContent = `to ${race.to}, ${(race.m / 1000).toFixed(1)} km`;
    layout(); setState('guess');
  }

  /** Metres driven after `s` simulated seconds. */
  function driven(run, s) {
    if (s >= run.s) return race.m;
    const k = Math.floor(s / step), a = run.at[Math.min(k, run.at.length - 1)];
    const last = k + 1 >= run.at.length, b = last ? race.m : run.at[k + 1];
    return a + (b - a) * Math.min(1, (s - k * step) / (last ? run.s - k * step || 1 : step));
  }

  function setState(next) {
    state = next;
    $('#raceGuess').hidden = state !== 'guess';
    $('#raceRun').hidden = state !== 'run';
    $('#raceResult').hidden = state !== 'done';
    showLanes(); draw(performance.now());
  }

  function showLanes() {
    runs.forEach((run, i) => {
      const s = Math.min(t, run.s), left = race.m - driven(run, s), waits = left > 0 && driven(run, s + 1) - driven(run, s) < 1;
      const [out, bar, note] = ['output', 'i', 'small'].map((q) => lanes[i].querySelector(q));
      out.textContent = clock(s);
      bar.style.transform = `scaleX(${1 - left / race.m})`;
      note.textContent = state === 'guess' ? 'Ready' : s >= run.s ? `Arrived. ${plural(run.red, 'red light')}, ${run.ms} ms network delay`
        : `${waits ? 'Stopped, ' : ''}${Math.ceil(left / 10) * 10} m to go`;
      lanes[i].classList.toggle('arrived', s >= run.s);
    });
  }

  function finish() {
    t = end;
    const gain = saved(race), [without, withIt] = runs;
    if (today && score.last !== day) {
      score = { last: day, streak: streak() + 1, played: score.played + 1, off: score.off + Math.abs(slider.value - gain), guess: +slider.value };
      try { localStorage.setItem(KEY, JSON.stringify(score)); } catch { /* storage blocked */ }
    }
    const guess = today ? score.guess : +slider.value, off = Math.abs(guess - gain);
    $('#raceGain').textContent = gain ? `SDNV saved ${plural(gain, 'second')}` : 'SDNV saved no time on this trip';
    $('#raceVerdict').textContent = off === 0 ? `You guessed ${guess}. Exactly right!`
      : `You guessed ${guess}, so you were ${off} off. ${off <= 3 ? 'So close!' : off <= 10 ? 'Good guess.' : off <= 20 ? 'Not bad.' : 'That one was hard.'}`;
    $('#raceWhy').textContent = without.red > withIt.red
      ? `The ambulance met ${plural(without.red, 'red light')} without SDNV and ${withIt.red || 'none'} with it.`
      : gain > 5 ? `The ambulance met ${plural(withIt.red, 'red light')} either way, but it lost less time on the road with SDNV.`
        : 'There was little in the ambulance’s way, so priority had little to add.';
    $('#raceShare').hidden = !today;
    $('#raceShare').textContent = 'Share your result';
    setState('done'); showScore();
  }

  // ── drawing ──
  function layout() {
    const dpr = Math.min(2, devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight, pad = Math.min(56, W * .12);
    const xs = path.map((p) => p[0]), ys = path.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const scale = Math.min((W - 2 * pad) / Math.max(1, x1 - x0), (H - 2 * pad) / Math.max(1, y1 - y0), .75);
    const X = (x) => W / 2 + (x - (x0 + x1) / 2) * scale, Y = (y) => H / 2 + (y - (y0 + y1) / 2) * scale;
    const color = themeColors(), back = document.createElement('canvas');
    back.width = cv.width = W * dpr; back.height = cv.height = H * dpr;
    const c = back.getContext('2d');
    c.setTransform(scale * dpr, 0, 0, scale * dpr, X(0) * dpr, Y(0) * dpr);
    strokeRoads(c, m.roads, color.road, 1 / scale);
    view = { dpr, W, H, X, Y, scale, color, back };
    line(c, race.m, color.road, 9 / scale, (x) => x, (y) => y);
    line(c, race.m, color.surface, 5 / scale, (x) => x, (y) => y);
  }

  function point(d) {
    d = Math.min(1, d / race.m) * cum[cum.length - 1];
    let i = 0;
    while (i < cum.length - 2 && cum[i + 1] < d) i++;
    const k = (d - cum[i]) / (cum[i + 1] - cum[i] || 1), [a, b] = [path[i], path[i + 1]];
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, i];
  }

  function line(c, d, col, width, X, Y) {
    const [x, y, last] = point(d);
    c.beginPath(); c.moveTo(X(path[0][0]), Y(path[0][1]));
    for (let i = 1; i <= last; i++) c.lineTo(X(path[i][0]), Y(path[i][1]));
    c.lineTo(X(x), Y(y));
    c.globalAlpha = 1; c.strokeStyle = col; c.lineWidth = width; c.lineJoin = c.lineCap = 'round'; c.stroke();
  }

  function draw(now) {
    const { dpr, W, H, X, Y, scale, color, back } = view;
    const disc = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); };
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, cv.width, cv.height); ctx.drawImage(back, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const far = runs.map((r) => driven(r, t)), cols = [color['ink-2'], color.em];

    // the roadside unit that gives priority to the SDNV ambulance
    if (state === 'run') {
      const [ax, ay] = point(far[1]);
      const near = m.rsus.map(([x, y]) => [Math.hypot(x - ax, y - ay), x, y]).sort((a, b) => a[0] - b[0])[0];
      if (near[0] <= m.range && t < runs[1].s) {
        disc(X(near[1]), Y(near[2]), m.range * scale);
        ctx.fillStyle = ctx.strokeStyle = color.em; ctx.lineWidth = 1;
        ctx.globalAlpha = .09; ctx.fill(); ctx.globalAlpha = .5; ctx.stroke();
      }
    }

    // longest trail first, so its uncovered end is the lead
    for (const i of far[1] >= far[0] ? [1, 0] : [0, 1]) if (far[i] > 0) line(ctx, far[i], cols[i], 5, X, Y);

    ctx.font = '700 14px Overpass, sans-serif'; ctx.textAlign = 'center'; ctx.lineJoin = 'round';
    const write = (text, x, y, col) => {
      const half = ctx.measureText(text).width / 2 + 6;
      x = Math.min(W - half, Math.max(half, x)); y = Math.min(H - 8, Math.max(18, y));
      ctx.globalAlpha = 1; ctx.lineWidth = 5; ctx.strokeStyle = color.surface; ctx.strokeText(text, x, y); ctx.fillStyle = col; ctx.fillText(text, x, y);
    };
    const [hx, hy] = path[path.length - 1];
    ctx.globalAlpha = 1; ctx.fillStyle = color.net; ctx.beginPath(); ctx.roundRect(X(hx) - 11, Y(hy) - 11, 22, 22, 6); ctx.fill();
    ctx.fillStyle = color.paper; ctx.fillText('H', X(hx), Y(hy) + 5);
    for (const i of [0, 1]) {
      if (state === 'done' || (state === 'run' && t >= runs[i].s)) continue;      // it is inside the hospital
      const [mx, my] = point(far[i]), x = X(mx), y = Y(my);
      for (let k = 0; k < 10 && !still.matches; k++) {
        const age = (k + (now / 1000 * 10) % 1) / 10;
        disc(x, y, 8 + 24 * age); ctx.strokeStyle = cols[i]; ctx.lineWidth = 1.4; ctx.globalAlpha = .6 * (1 - age); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      disc(x, y, 9.5); ctx.fillStyle = color.surface; ctx.fill();
      disc(x, y, 7); ctx.fillStyle = cols[i]; ctx.fill();
      write(state === 'guess' ? (i ? 'Start' : '') : i ? 'With SDNV' : 'Without', x, i ? y - 18 : y + 28, state === 'guess' ? color.ink : i ? color['em-ink'] : cols[0]);
    }
  }

  // ── play ──
  slider.addEventListener('input', () => { $('#guessOut').textContent = `${slider.value} s`; });
  const start = () => {
    t = 0;
    if (still.matches) return finish();
    setState('run');
    if (cv.getBoundingClientRect().top < 50) box.scrollIntoView({ behavior: 'smooth' });      // phones: bring the map back
  };
  $('#raceGuess').addEventListener('submit', (e) => { e.preventDefault(); $('#raceYour').textContent = `Your guess: ${plural(+slider.value, 'second')}`; start(); });
  $('#raceSkip').addEventListener('click', finish);
  $('#raceAgain').addEventListener('click', () => { $('#raceYour').textContent = 'Watching again'; start(); });
  $('#raceMore').addEventListener('click', () => load((races.indexOf(race) + 1 + Math.floor(Math.random() * (races.length - 1))) % races.length, false));
  $('#raceShare').addEventListener('click', async () => {
    const off = Math.abs(score.guess - saved(race));
    const text = `${off ? `I was ${plural(off, 'second')} off` : 'I got it exactly right'} in today’s SDNV ambulance race. Can you beat that?`, url = 'https://sdnv.web.app/#today';
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ text, url });
      else { await navigator.clipboard.writeText(`${text} ${url}`); $('#raceShare').textContent = 'Copied, now paste it'; }
    } catch { /* the visitor closed the share sheet */ }
  });

  const relayout = () => { layout(); draw(performance.now()); };
  addEventListener('resize', relayout);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', relayout);
  load(day % races.length, true);
  if (score.last === day) finish(); else showScore();
  box.classList.add('ready');
  document.fonts.ready.then(() => draw(performance.now()));
  if (!still.matches) whileVisible(box, (now, dt) => {
    if (state === 'run') {
      t += dt / 1000 * end / SHOW_S;
      if (t >= end) finish(); else showLanes();
    }
    draw(now);
  });
})();
