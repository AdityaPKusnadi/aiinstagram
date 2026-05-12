/**
 * src/utils/logger.js – Winston logger with file + console transports
 */
const { createLogger, format, transports } = require('winston');
const path = require('path');

const logger = createLogger({
  level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
  format: format.combine(
    format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    format.errors({ stack: true }),
    format.printf(({ timestamp, level, message, stack }) => {
      return stack
        ? `${timestamp} [${level.toUpperCase()}] ${message}\n${stack}`
        : `${timestamp} [${level.toUpperCase()}] ${message}`;
    })
  ),
  transports: [
    new transports.Console({
      format: format.combine(format.colorize(), format.simple()),
    }),
    new transports.File({
      filename: path.join(__dirname, '../../data/logs/error.log'),
      level: 'error',
      maxsize: 5_000_000,
      maxFiles: 3,
    }),
    new transports.File({
      filename: path.join(__dirname, '../../data/logs/combined.log'),
      maxsize: 10_000_000,
      maxFiles: 5,
    }),
  ],
});

module.exports = logger;
