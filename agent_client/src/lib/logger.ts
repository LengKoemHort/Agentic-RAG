/**
 * Logger utility - Provides structured logging across the application
 * Supports multiple log levels: debug, info, warn, error
 *
 * Warn and error entries are written to a server-side log file
 * (logs/frontend.log via the /log route) and are deliberately NOT printed
 * to the browser console, so nothing surfaces in the Next.js dev overlay.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

interface LogEntry {
  timestamp: string;
  level: LogLevel;
  module: string;
  message: string;
  data?: unknown;
  error?: Error;
}

class Logger {
  private isDevelopment = typeof window !== 'undefined' ? process.env.NODE_ENV === 'development' : true;

  private formatMessage(entry: LogEntry): string {
    const { timestamp, level, module, message } = entry;
    return `[${timestamp}] [${level.toUpperCase()}] [${module}] ${message}`;
  }

  private writeToLogFile(entry: LogEntry, error?: Error) {
    if (typeof window === "undefined") return;
    const payload = {
      timestamp: entry.timestamp,
      level: entry.level,
      module: entry.module,
      message: entry.message,
      error: error?.stack || error?.message || "",
      data: entry.data,
    };
    fetch("/log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).catch(() => {});
  }

  private log(level: LogLevel, module: string, message: string, data?: unknown, error?: Error) {
    const entry: LogEntry & { [key: string]: any } = {
      timestamp: new Date().toISOString(),
      level,
      module,
      message,
    };

    if (data) {
      entry.data = data;
    }

    if (error) {
      entry.error = error;
    }

    switch (level) {
      case 'debug':
        if (this.isDevelopment) {
          console.debug(this.formatMessage(entry), data || '');
        }
        break;
      case 'info':
        if (this.isDevelopment) {
          console.info(this.formatMessage(entry), data || '');
        }
        break;
      case 'warn':
      case 'error':
        this.writeToLogFile(entry, error);
        break;
    }
  }

  debug(module: string, message: string, data?: unknown) {
    this.log('debug', module, message, data);
  }

  info(module: string, message: string, data?: unknown) {
    this.log('info', module, message, data);
  }

  warn(module: string, message: string, data?: unknown) {
    this.log('warn', module, message, data);
  }

  error(module: string, message: string, error?: Error | unknown, data?: unknown) {
    let err: Error;
    if (error instanceof Error) {
      err = error;
    } else if (typeof error === 'string') {
      err = new Error(error);
    } else {
      try {
        err = new Error(JSON.stringify(error));
      } catch {
        err = new Error(String(error));
      }
    }
    this.log('error', module, message, data, err);
  }
}

export const logger = new Logger();
