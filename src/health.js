'use strict';

const http = require('http');
const logger = require('./logger');

/**
 * Minimal HTTP health server so Node.js hosts (Wispbyte, Freesrv, ...) can
 * probe the process. Serves JSON 200 on `/` and `/health`, 404 elsewhere.
 *
 * @param {object} options
 * @param {() => object} options.getStatus  extra status fields (connected, uptime, ...)
 */
function createHealthServer({ getStatus = () => ({}) } = {}) {
  return http.createServer((req, res) => {
    const urlPath = String(req.url || '/').split('?')[0];

    if (req.method === 'GET' && (urlPath === '/' || urlPath === '/health')) {
      let statusFields = {};
      try {
        statusFields = getStatus() || {};
      } catch {
        statusFields = {};
      }
      const body = JSON.stringify({
        status: 'ok',
        service: 'reza-selfbot',
        ...statusFields,
        timestamp: new Date().toISOString(),
      });
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Length': Buffer.byteLength(body),
      });
      res.end(body);
      return;
    }

    const body = JSON.stringify({ status: 'error', message: 'not found' });
    res.writeHead(404, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
    });
    res.end(body);
  });
}

function startHealthServer({ port, getStatus }) {
  const server = createHealthServer({ getStatus });

  server.on('error', (err) => {
    logger.warn(`سرور سلامت روی پورت ${port} اجرا نشد:`, err.message || err);
  });

  server.listen(port, '0.0.0.0', () => {
    logger.info(`Health server listening on http://0.0.0.0:${port} (GET / or /health)`);
  });

  return server;
}

module.exports = { createHealthServer, startHealthServer };
