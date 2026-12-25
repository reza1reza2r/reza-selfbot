'use strict';

const http = require('http');
const logger = require('./logger');

function sendHealth(res, getStatus) {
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
}

function sendNotFound(res) {
  const body = JSON.stringify({ status: 'error', message: 'not found' });
  res.writeHead(404, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

/**
 * Minimal HTTP health server so Node.js hosts (Wispbyte, Freesrv, Railway...)
 * can probe the process. Serves JSON 200 on `/` and `/health`, 404 elsewhere.
 *
 * An optional `route(req, res, urlPath)` handler runs first and returns true
 * when it handled the request itself (used by the setup web-login wizard).
 *
 * @param {object} options
 * @param {() => object} options.getStatus  extra status fields (connected, uptime, ...)
 * @param {(req, res, urlPath) => boolean|Promise<boolean>} [options.route]
 */
function createHealthServer({ getStatus = () => ({}), route = null } = {}) {
  return http.createServer((req, res) => {
    const urlPath = String(req.url || '/').split('?')[0];

    const handleHealthOr404 = () => {
      if (req.method === 'GET' && (urlPath === '/' || urlPath === '/health')) {
        sendHealth(res, getStatus);
        return;
      }
      sendNotFound(res);
    };

    if (typeof route === 'function') {
      Promise.resolve()
        .then(() => route(req, res, urlPath))
        .then((handled) => {
          if (!handled) handleHealthOr404();
        })
        .catch((err) => {
          logger.error('خطای مسیر HTTP:', (err && err.message) || err);
          if (!res.headersSent) {
            const body = JSON.stringify({ status: 'error', message: 'internal error' });
            res.writeHead(500, {
              'Content-Type': 'application/json; charset=utf-8',
              'Content-Length': Buffer.byteLength(body),
            });
            res.end(body);
          } else {
            try {
              res.end();
            } catch {
              // ignore
            }
          }
        });
      return;
    }

    handleHealthOr404();
  });
}

function startHealthServer({ port, getStatus, route }) {
  const server = createHealthServer({ getStatus, route });

  server.on('error', (err) => {
    logger.warn(`سرور سلامت روی پورت ${port} اجرا نشد:`, err.message || err);
  });

  server.listen(port, '0.0.0.0', () => {
    logger.info(`Health server listening on http://0.0.0.0:${port} (GET / or /health)`);
  });

  return server;
}

module.exports = { createHealthServer, startHealthServer };
