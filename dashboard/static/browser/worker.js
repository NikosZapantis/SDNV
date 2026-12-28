/* Runs the Python simulation (engine.zip, built by tools/build_site.py) with Pyodide, off the page's main thread.
   Pyodide comes from a CDN: about 6 MB on the first visit, cached by the browser afterwards. */
const PYODIDE = 'https://cdn.jsdelivr.net/npm/pyodide@314.0.8/';
const TURN_MS = 100;                    // DT in sdnv/world.py

let sim = null;
onmessage = ({ data }) => sim?.command(JSON.stringify(data));

async function engine() {
  const r = await fetch('/engine.zip');
  if (!r.ok) throw new Error(`engine.zip: HTTP ${r.status}`);
  return r.arrayBuffer();
}

try {
  const [{ loadPyodide }, zip] = await Promise.all([import(`${PYODIDE}pyodide.mjs`), engine()]);
  const py = await loadPyodide({ indexURL: PYODIDE });
  py.unpackArchive(zip, 'zip', { extractDir: '/app' });
  py.runPython('import sys; sys.path.insert(0, "/app")');
  const s = py.pyimport('sdnv.browser').BrowserSim((kind, json) => postMessage([kind, json]));
  s.start();
  sim = s;
  setInterval(() => sim.turn(), TURN_MS);
} catch (e) {
  postMessage(['failed', JSON.stringify(String(e.message || e).trim().split('\n').pop())]);
}
