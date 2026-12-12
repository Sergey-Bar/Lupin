const { createServer } = require('node:http');
const { createReadStream } = require('node:fs');
const { join } = require('node:path');

// The fixture has one page. Serving that file and nothing else keeps the request path out of
// any filesystem lookup; the recipe visits `/index.html` and only needs the heading.
const page = join(process.cwd(), 'index.html');

createServer((_request, response) => {
  const stream = createReadStream(page);
  stream.on('error', () => {
    response.statusCode = 404;
    response.end('not found');
  });
  response.setHeader('content-type', 'text/html; charset=utf-8');
  stream.pipe(response);
}).listen(8080);
