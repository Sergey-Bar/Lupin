const { createServer } = require('node:http');
const { createReadStream } = require('node:fs');
const { extname, join } = require('node:path');

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

createServer((request, response) => {
  const path = join(
    process.cwd(),
    decodeURIComponent((request.url ?? '/').split('?')[0] ?? '/').replace(/^\/+/u, '') ||
      'index.html',
  );
  const stream = createReadStream(path);
  stream.on('error', () => {
    response.statusCode = 404;
    response.end('not found');
  });
  response.setHeader('content-type', types[extname(path)] ?? 'application/octet-stream');
  stream.pipe(response);
}).listen(8080);
