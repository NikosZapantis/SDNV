'use strict';
/* Stands in for Socket.IO on the public site, where no server is running: the same io().on / .emit
   that app.js uses, connected to a simulation in a web worker (worker.js). */
function io() {
  const handlers = {};
  const fire = (kind, data) => (handlers[kind] || []).forEach((fn) => fn(data));
  const failed = (why) => fire('link', { state: 'failed', text: `The simulation could not start. Reload the page to try again. (${why})` });
  const worker = new Worker('/browser/worker.js', { type: 'module' });
  worker.onmessage = ({ data: [kind, json] }) => {
    const data = JSON.parse(json);
    if (kind === 'failed') { failed(data); return; }
    if (kind === 'init') fire('link', { state: 'connected' });
    fire(kind, data);
  };
  worker.onerror = (e) => failed(e.message || 'this browser cannot run it');
  setTimeout(() => fire('link', { state: 'starting', text: 'Starting the simulation in your browser. The first visit takes a few seconds…' }));
  return {
    on(kind, fn) { (handlers[kind] ||= []).push(fn); },
    emit(_event, cmd) { worker.postMessage(cmd); },
  };
}
