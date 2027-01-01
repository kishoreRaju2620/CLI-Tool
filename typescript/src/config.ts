import { parseArgs } from 'node:util';
import {
  ConfigError,
  type CliAction,
  type LogLevel,
  type OutputFormat,
  type SortField,
} from './types.js';

const VALID_FORMATS = new Set<string>(['table', 'json']);
const VALID_SORTS = new Set<string>([
  'campaign',
  'clicks',
  'cost',
  'conversions',
  'cpa',
]);
const VALID_LOG_LEVELS = new Set<string>(['DEBUG', 'INFO', 'WARNING', 'ERROR']);

export const HELP_TEXT = `Usage: ad-report <file.csv> [more.csv ...] [options]

Options:
  --format <table|json>   Output format (env: AD_REPORT_FORMAT, default: table)
  --sort <field>          Sort by campaign|clicks|cost|conversions|cpa (default: campaign)
  --strict                Fail with exit code 2 on the first invalid row
  -h, --help              Show this help message

Environment:
  AD_REPORT_FORMAT        Default output format (table or json)
  AD_REPORT_LOG_LEVEL     DEBUG, INFO, WARNING, or ERROR (default: WARNING)
`;

function parseFormat(raw: string, source: string): OutputFormat {
  const normalized = raw.trim().toLowerCase();
  if (!VALID_FORMATS.has(normalized)) {
    throw new ConfigError(`Invalid ${source} '${raw}'. Expected one of: table, json.`);
  }
  return normalized as OutputFormat;
}

function parseSort(raw: string): SortField {
  const normalized = raw.trim().toLowerCase();
  if (!VALID_SORTS.has(normalized)) {
    throw new ConfigError(
      `Invalid --sort '${raw}'. Expected one of: campaign, clicks, cost, conversions, cpa.`,
    );
  }
  return normalized as SortField;
}

function parseLogLevel(raw: string): LogLevel {
  const normalized = raw.trim().toUpperCase();
  if (!VALID_LOG_LEVELS.has(normalized)) {
    throw new ConfigError(
      `Invalid AD_REPORT_LOG_LEVEL '${raw}'. Expected one of: DEBUG, INFO, WARNING, ERROR.`,
    );
  }
  return normalized as LogLevel;
}

export function resolveCliAction(
  argv: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): CliAction {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: {
        format: { type: 'string' },
        sort: { type: 'string' },
        strict: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new ConfigError(message);
  }

  if (parsed.values.help) {
    return { kind: 'help', text: HELP_TEXT };
  }

  if (parsed.positionals.length === 0) {
    throw new ConfigError('Missing required CSV file path. Run with --help for usage.');
  }

  const rawEnvFormat = env['AD_REPORT_FORMAT'];
  const format =
    parsed.values.format !== undefined
      ? parseFormat(parsed.values.format, '--format')
      : rawEnvFormat !== undefined
        ? parseFormat(rawEnvFormat, 'AD_REPORT_FORMAT')
        : 'table';

  const sort =
    parsed.values.sort !== undefined ? parseSort(parsed.values.sort) : 'campaign';

  const rawLogLevel = env['AD_REPORT_LOG_LEVEL'];
  const logLevel = rawLogLevel !== undefined ? parseLogLevel(rawLogLevel) : 'WARNING';

  return {
    kind: 'run',
    config: {
      files: parsed.positionals,
      format,
      sort,
      strict: parsed.values.strict,
      logLevel,
    },
  };
}
