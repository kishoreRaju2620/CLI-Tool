export type OutputFormat = 'table' | 'json';
export type SortField = 'campaign' | 'clicks' | 'cost' | 'conversions' | 'cpa';
export type LogLevel = 'DEBUG' | 'INFO' | 'WARNING' | 'ERROR';

export interface CliConfig {
  readonly files: readonly string[];
  readonly format: OutputFormat;
  readonly sort: SortField;
  readonly strict: boolean;
  readonly logLevel: LogLevel;
}

export type CliAction =
  | { readonly kind: 'help'; readonly text: string }
  | { readonly kind: 'run'; readonly config: CliConfig };

export type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string };

export interface AdClickRow {
  readonly date: string;
  readonly campaign: string;
  readonly clicks: number;
  readonly costUsd: number;
  readonly conversions: number;
}

export interface FileReadResult {
  readonly filePath: string;
  readonly rows: readonly AdClickRow[];
  readonly rowsSkipped: number;
}

export interface CampaignSummary {
  readonly campaign: string;
  readonly clicks: number;
  readonly cost_usd: number;
  readonly conversions: number;
  readonly cpc: number | null;
  readonly cvr: number | null;
  readonly cpa: number | null;
}

export interface ReportTotals {
  readonly clicks: number;
  readonly cost_usd: number;
  readonly conversions: number;
}

export interface Report {
  readonly rows_processed: number;
  readonly rows_skipped: number;
  readonly totals: ReportTotals;
  readonly campaigns: readonly CampaignSummary[];
}

export class CliError extends Error {
  readonly exitCode: 1 | 2;

  constructor(message: string, exitCode: 1 | 2) {
    super(message);
    this.name = this.constructor.name;
    this.exitCode = exitCode;
  }
}

export class ConfigError extends CliError {
  constructor(message: string) {
    super(message, 1);
  }
}

export class InputError extends CliError {
  constructor(message: string) {
    super(message, 1);
  }
}

export class StrictValidationError extends CliError {
  constructor(message: string) {
    super(message, 2);
  }
}
