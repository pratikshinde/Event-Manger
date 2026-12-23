// Loads the app's own TypeScript into Node, using the Vite that already builds it: no extra test packages.
import { fileURLToPath } from 'node:url';
import { after } from 'node:test';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));

/** The few browser things the editor's store touches when it is imported. */
export function fakeBrowser(saved) {
  const box = new Map(saved ? [['venue3d-poc-scene-v1', saved]] : []);
  globalThis.window = globalThis;
  globalThis.localStorage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, String(v)), removeItem: (k) => box.delete(k) };
  return box;
}

/** A few decor types paint their own textures while drawing. Call after loading, so no library mistakes Node for a browser. */
export function fakeCanvas() {
  const context = new Proxy({}, { get: (made, key) => made[key] ?? (made[key] = () => context), set: (made, key, v) => ((made[key] = v), true) });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => context }) };
}

export async function loader() {
  const server = await createServer({ root, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  after(() => server.close());
  return (path) => server.ssrLoadModule(`/src/${path}`);
}
