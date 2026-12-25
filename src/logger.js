'use strict';

function timestamp() {
  return new Date().toISOString();
}

function normalize(arg) {
  if (arg instanceof Error) return arg.stack || arg.message;
  return arg;
}

const logger = {
  info(...args) {
    console.log(`[${timestamp()}] [INFO]`, ...args.map(normalize));
  },
  warn(...args) {
    console.warn(`[${timestamp()}] [WARN]`, ...args.map(normalize));
  },
  error(...args) {
    console.error(`[${timestamp()}] [ERROR]`, ...args.map(normalize));
  },
};

module.exports = logger;
