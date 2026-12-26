// Renders the sound bank away from the main thread. Gets { jobs: [[name, variation], ...] }, answers one message per sound.
import { render } from './audioSounds.js';
self.onmessage = ({ data }) => { for (const [name, i] of data.jobs) { const { ch, sr } = render(name, i); self.postMessage({ name, i, ch, sr }, ch.map((c) => c.buffer)); } self.postMessage({ done: true }); };
