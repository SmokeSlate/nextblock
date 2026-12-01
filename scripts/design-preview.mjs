import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';

// Local, read-only design prototype. It never calls the WickCentral API.
const port = Number(process.env.PORT || 4173);
createServer(async (request, response) => {
  if (request.url === '/' || request.url?.startsWith('/?')) {
    const html = await readFile(new URL('../native/WickCentral.App/design-prototype.html', import.meta.url));
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
    response.end(html);
    return;
  }
  response.writeHead(404);
  response.end();
}).listen(port, '127.0.0.1', () => console.log(`Design prototype: http://127.0.0.1:${port}`));
