// Runs Duoke on this computer, with its own introductions service, for testing.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ExpressPeerServer } from 'peer';
import express from 'express';

const root = fileURLToPath(new URL('..', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

export async function serve(port = 8080) {
  const app = express();
  const server = createServer(app);
  app.use('/signal', ExpressPeerServer(server, { path: '/' }));
  app.use(async (req, res) => {
    const path = normalize(decodeURIComponent(req.path)).replace(/\/$/, '/index.html');
    try {
      const body = await readFile(join(root, path));
      res.setHeader('content-type', types[extname(path)] ?? 'application/octet-stream');
      res.end(body);
    } catch {
      res.statusCode = 404;
      res.end();
    }
  });
  await new Promise((done) => server.listen(port, '127.0.0.1', done));
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await serve(Number(process.env.PORT ?? 8080));
  console.log(`Duoke is at http://localhost:${process.env.PORT ?? 8080}`);
}
