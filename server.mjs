// Servidor casero para leer tu biblioteca desde el móvil (sin dependencias).
//
// Uso (en el Mac, dentro de la carpeta del repo):
//   node server.mjs "/ruta/a/la/carpeta/exportada" [puerto]
//
// La carpeta es la que creó el botón "💾 Exportar" de la web (lleva dentro library.json).
// Sirve la propia web (index.html) y los cómics, con soporte de Range. Pensado para usarse
// dentro de tu red privada de Tailscale (o tu wifi de casa): no tiene contraseña.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = path.dirname(fileURLToPath(import.meta.url));
const comicsDir = path.resolve(process.argv[2] || '');
const port = Number(process.argv[3]) || 8787;

if (!process.argv[2] || !fs.existsSync(path.join(comicsDir, 'library.json'))) {
  console.error('Uso: node server.mjs "/ruta/a/la/carpeta/exportada" [puerto]');
  console.error('Esa carpeta debe contener library.json (lo crea el botón Exportar de la web).');
  process.exit(1);
}

const types = {
  '.html': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json',
};

// Devuelve la ruta absoluta solo si queda dentro de la carpeta base (evita ../)
function inside(base, rel) {
  const full = path.resolve(base, '.' + path.sep + rel);
  return full === base || full.startsWith(base + path.sep) ? full : null;
}

function sendFile(req, res, file, type) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('No encontrado'); }
    const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (range) {
      let start = range[1] === '' ? st.size - Number(range[2]) : Number(range[1]);
      let end = range[1] === '' || range[2] === '' ? st.size - 1 : Number(range[2]);
      end = Math.min(end, st.size - 1);
      if (!(start >= 0) || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
      return req.method === 'HEAD' ? res.end() : fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { ...headers, 'Content-Length': st.size });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end(); }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }

  if (url === '/library.json') return sendFile(req, res, path.join(comicsDir, 'library.json'), types['.json']);
  if (url.startsWith('/files/')) {
    const file = inside(comicsDir, url.slice('/files/'.length));
    if (!file || path.basename(file) === 'library.json') { res.writeHead(403); return res.end(); }
    return sendFile(req, res, file, 'application/octet-stream');
  }
  // la propia web: solo archivos sueltos de la carpeta de la app (nada de .git ni node_modules)
  const rel = url === '/' ? 'index.html' : url.slice(1);
  if (rel.split('/').some((p) => p.startsWith('.') || p === 'node_modules')) { res.writeHead(403); return res.end(); }
  const file = inside(appDir, rel);
  if (!file) { res.writeHead(403); return res.end(); }
  sendFile(req, res, file, types[path.extname(file)] || 'application/octet-stream');
}).listen(port, '0.0.0.0', () => {
  console.log(`Biblioteca en marcha:  http://localhost:${port}`);
  console.log('Desde el móvil (con Tailscale): http://<nombre-de-tu-mac>:' + port);
  console.log('Carpeta de cómics: ' + comicsDir);
});
