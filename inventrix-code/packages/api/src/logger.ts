// Structured JSON logger (FR-52). No external dependency. Emits one JSON object
// per line to stdout/stderr so CloudWatch Logs can parse fields directly.

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

interface LogFields {
  [key: string]: unknown;
}

function write(level: LogLevel, message: string, fields: LogFields = {}): void {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...fields,
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    process.stderr.write(line + '\n');
  } else {
    process.stdout.write(line + '\n');
  }
}

export interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  child(bindings: LogFields): Logger;
}

function createLogger(bindings: LogFields = {}): Logger {
  return {
    debug: (message, fields) => write('debug', message, { ...bindings, ...fields }),
    info: (message, fields) => write('info', message, { ...bindings, ...fields }),
    warn: (message, fields) => write('warn', message, { ...bindings, ...fields }),
    error: (message, fields) => write('error', message, { ...bindings, ...fields }),
    child: (childBindings) => createLogger({ ...bindings, ...childBindings }),
  };
}

export const logger = createLogger();
