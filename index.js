'use strict';
const http = require('node:http');
const router = require('./lib/router');

const server = http.createServer((req, res) => {
    router.route(req, res).catch((e) => {
      console.error('Handler Error', e);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      res.end('サーバーエラーが発生しました');
    });
  })
  .on('error', e => {
    console.error('Server Error', e);
  })
  .on('clientError', e => {
    console.error('Client Error', e);
  });

server.requestTimeout = 30 * 1000;
server.headersTimeout = 20 * 1000;

const port = Number(process.env.PORT) || 8000;
server.listen(port, () => {
  console.info(`Listening on ${port}`);
});
