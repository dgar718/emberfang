// Worker: imports an SDF module by URL, meshes it off the main thread and sends the arrays back.
import { meshSDF } from './sdf.js';
self.onmessage = async (ev) => {
  const { id, url, name, params } = ev.data;
  try {
    const m = await import(url), r = meshSDF(m[name](params)), tr = [r.position.buffer, r.normal.buffer, r.index.buffer];
    if (r.ao) tr.push(r.ao.buffer);
    for (const k in r.attributes) tr.push(r.attributes[k].array.buffer);
    self.postMessage({ id, r }, tr);
  } catch (e) { self.postMessage({ id, error: String((e && e.stack) || e) }); }
};
