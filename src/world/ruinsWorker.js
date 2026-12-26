// Worker for the stone blocks of the ruins: runs buildStones off the main thread and sends the arrays back.
import { buildStones } from './ruinsShapes.js';
self.onmessage = ({ data }) => {
  try { const r = buildStones(data.job), t = [r.position.buffer, r.normal.buffer, r.index.buffer, r.ao.buffer]; for (const k in r.attributes) t.push(r.attributes[k].array.buffer); self.postMessage({ id: data.id, r }, t); } catch (e) { self.postMessage({ id: data.id, error: String(e?.stack || e) }); }
};
