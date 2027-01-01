import type { LogLevel } from './types.js';

const LEVEL_WEIGHT: Record<LogLevel, number> = {
  DEBUG: 10,
  INFO: 20,
  WARNING: 30,
  ERROR: 40,
};

export interface Writer {
  write(chunk: string): unknown;
}

export class Logger {
  private readonly threshold: number;
  private readonly stream: Writer;

  constructor(level: LogLevel, stream: Writer = process.stderr) {
    this.threshold = LEVEL_WEIGHT[level];
    this.stream = stream;
  }

  debug(message: string): void {
    this.log('DEBUG', message);
  }

  info(message: string): void {
    this.log('INFO', message);
  }

  warning(message: string): void {
    this.log('WARNING', message);
  }

  error(message: string): void {
    this.log('ERROR', message);
  }

  private log(level: LogLevel, message: string): void {
    if (LEVEL_WEIGHT[level] < this.threshold) {
      return;
    }
    this.stream.write(`${level}: ${message}\n`);
  }
}
