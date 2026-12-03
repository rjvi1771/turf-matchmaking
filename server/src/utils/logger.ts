import pino, { type DestinationStream, type Logger } from 'pino';

export type { Logger };

export function createLogger(
  level: string = 'info',
  stream?: DestinationStream
): Logger {
  const options: pino.LoggerOptions = {
    level,
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
        'headers.authorization',
        'headers.cookie',
        'headers["set-cookie"]',
        'authorization',
        'cookie',
        'set-cookie',
      ],
      remove: true,
    },
  };

  return stream ? pino(options, stream) : pino(options);
}

export const logger: Logger = createLogger();
