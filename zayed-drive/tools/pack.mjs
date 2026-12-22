// npm run pack - writes dist/, a copy for web hosting with the ~590 chunk files bundled into 1.6 km packs.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), out = path.join(root, 'dist'), P = 4;
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(path.join(out, 'data'), { recursive: true });
for (const f of ['index.html', 'style.css', 'src', 'vendor', 'data/height.bin']) fs.cpSync(path.join(root, f), path.join(out, f), { recursive: true });
const world = JSON.parse(fs.readFileSync(path.join(root, 'data/world.json'))), groups = new Map();
for (const k of world.chunks) { const [x, z] = k.split('_').map(Number), g = `${Math.floor(x / P)}_${Math.floor(z / P)}`; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(k); }
for (const [g, keys] of groups) { // [uint32 header length][JSON {chunk: [binStart, binLength, jsonStart, jsonLength]}][bytes]
  const head = {}, body = []; let o = 0; for (const k of keys) head[k] = ['bin', 'json'].flatMap(e => { const b = fs.readFileSync(path.join(root, 'data/chunks', `${k}.${e}`)), s = o; body.push(b); o += b.length; return [s, b.length]; });
  const h = Buffer.from(JSON.stringify(head)), n = Buffer.alloc(4); n.writeUInt32LE(h.length); fs.writeFileSync(path.join(out, 'data', `pack_${g}.bin`), Buffer.concat([n, h, ...body]));
}
world.packSize = P; fs.writeFileSync(path.join(out, 'data/world.json'), JSON.stringify(world)); console.log(`dist/ ready: ${groups.size} packs`);
