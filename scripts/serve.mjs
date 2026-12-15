import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { parse } from 'yaml';
const root = resolve('_site');
const prefix = (parse(await readFile('_config.yml', 'utf8')).baseurl || '').replace(/\/$/, '');
const types = { '.html':'text/html; charset=utf-8', '.css':'text/css', '.js':'text/javascript', '.svg':'image/svg+xml', '.png':'image/png', '.webp':'image/webp', '.mp4':'video/mp4', '.vtt':'text/vtt', '.woff2':'font/woff2', '.ics':'text/calendar', '.txt':'text/plain', '.xml':'application/xml' };
const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (pathname === prefix) {res.writeHead(302,{Location:prefix+'/'});return res.end();}
    if (!pathname.startsWith(prefix + '/')) {res.writeHead(404);return res.end('Not found');}
    let path = resolve(root, '.' + pathname.slice(prefix.length));
    if (!(path === root || path.startsWith(root+sep))) {res.writeHead(403);return res.end();}
    if ((await stat(path)).isDirectory()) path = resolve(path, 'index.html');
    const body = await readFile(path);
    const headers = { 'Content-Type':types[extname(path)] || 'application/octet-stream', 'Cache-Control':'no-store', 'Accept-Ranges':'bytes' };
    // Native video players request individual byte ranges to probe and seek.
    const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    if (range) {
      const start = Number(range[1]);
      const end = Math.min(range[2] ? Number(range[2]) : body.length - 1, body.length - 1);
      if (start > end) return res.writeHead(416, { 'Content-Range':`bytes */${body.length}` }).end();
      res.writeHead(206, { ...headers, 'Content-Range':`bytes ${start}-${end}/${body.length}`, 'Content-Length':end-start+1 });
      return res.end(body.subarray(start, end + 1));
    }
    res.writeHead(200, { ...headers, 'Content-Length':body.length });res.end(body);
  } catch {res.writeHead(404);res.end('Not found');}
});
const port = Number(process.env.PORT || 4173);
server.listen(port, '127.0.0.1', () => console.log(`Preview: http://127.0.0.1:${port}${prefix}/`));
process.on('SIGTERM',()=>server.close());
