import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import type { Logger } from './logger.js';
import {
  InputError,
  StrictValidationError,
  type AdClickRow,
  type FileReadResult,
  type ParseResult,
} from './types.js';

const REQUIRED_COLUMNS = [
  'date',
  'campaign',
  'clicks',
  'cost_usd',
  'conversions',
] as const;

type RequiredColumn = (typeof REQUIRED_COLUMNS)[number];
type HeaderMap = Record<RequiredColumn, number>;

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const NON_NEG_INT_RE = /^\d+$/;

export function splitCsvLine(line: string): ParseResult<string[]> {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line.charAt(i);
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === ',') {
      fields.push(current);
      current = '';
    } else if (ch === '"' && current.length === 0) {
      inQuotes = true;
    } else {
      current += ch;
    }
  }

  if (inQuotes) {
    return { ok: false, error: 'unclosed quoted field' };
  }

  fields.push(current);
  return { ok: true, value: fields };
}

function buildHeaderMap(columns: readonly string[]): ParseResult<HeaderMap> {
  const indexByName = new Map<string, number>();
  columns.forEach((col, idx) => {
    indexByName.set(col.trim(), idx);
  });

  const missing = REQUIRED_COLUMNS.filter((name) => !indexByName.has(name));
  if (missing.length > 0) {
    return {
      ok: false,
      error: `Missing required CSV column(s): ${missing.join(', ')}`,
    };
  }

  return {
    ok: true,
    value: {
      date: indexByName.get('date') as number,
      campaign: indexByName.get('campaign') as number,
      clicks: indexByName.get('clicks') as number,
      cost_usd: indexByName.get('cost_usd') as number,
      conversions: indexByName.get('conversions') as number,
    },
  };
}

function isValidIsoDate(raw: string): boolean {
  const match = ISO_DATE_RE.exec(raw);
  if (match === null) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function parseNonNegInt(raw: string, field: string): ParseResult<number> {
  if (!NON_NEG_INT_RE.test(raw)) {
    return {
      ok: false,
      error: `${field} must be a non-negative integer, got '${raw}'`,
    };
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) {
    return { ok: false, error: `${field} is out of range, got '${raw}'` };
  }
  return { ok: true, value };
}

function parseNonNegNumber(raw: string, field: string): ParseResult<number> {
  if (raw.length === 0) {
    return { ok: false, error: `${field} is empty` };
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    return {
      ok: false,
      error: `${field} must be a non-negative finite number, got '${raw}'`,
    };
  }
  return { ok: true, value };
}

export function validateRow(
  headerMap: HeaderMap,
  fields: readonly string[],
): ParseResult<AdClickRow> {
  const date = (fields[headerMap.date] ?? '').trim();
  const campaign = (fields[headerMap.campaign] ?? '').trim();
  const rawClicks = (fields[headerMap.clicks] ?? '').trim();
  const rawCost = (fields[headerMap.cost_usd] ?? '').trim();
  const rawConversions = (fields[headerMap.conversions] ?? '').trim();

  if (!isValidIsoDate(date)) {
    return { ok: false, error: `invalid date '${date}' (expected YYYY-MM-DD)` };
  }
  if (campaign.length === 0) {
    return { ok: false, error: 'campaign must be non-empty' };
  }

  const clicks = parseNonNegInt(rawClicks, 'clicks');
  if (!clicks.ok) return clicks;

  const costUsd = parseNonNegNumber(rawCost, 'cost_usd');
  if (!costUsd.ok) return costUsd;

  const conversions = parseNonNegInt(rawConversions, 'conversions');
  if (!conversions.ok) return conversions;

  if (conversions.value > clicks.value) {
    return {
      ok: false,
      error: `conversions (${String(conversions.value)}) cannot exceed clicks (${String(clicks.value)})`,
    };
  }

  return {
    ok: true,
    value: {
      date,
      campaign,
      clicks: clicks.value,
      costUsd: costUsd.value,
      conversions: conversions.value,
    },
  };
}

export interface ReadOptions {
  readonly strict: boolean;
}

export async function readClicksFile(
  filePath: string,
  options: ReadOptions,
  logger: Logger,
): Promise<FileReadResult> {
  const stream = createReadStream(filePath, { encoding: 'utf8' });
  const rl = createInterface({ input: stream, crlfDelay: Infinity });

  const rows: AdClickRow[] = [];
  let rowsSkipped = 0;
  let headerMap: HeaderMap | null = null;
  let lineNumber = 0;

  try {
    for await (const rawLine of rl) {
      lineNumber += 1;
      const line = lineNumber === 1 ? rawLine.replace(/^\uFEFF/, '') : rawLine;
      if (line.trim().length === 0) {
        continue;
      }

      const splitResult = splitCsvLine(line);
      if (headerMap === null) {
        if (!splitResult.ok) {
          throw new InputError(
            `${filePath}:${String(lineNumber)}: malformed header (${splitResult.error})`,
          );
        }
        const mapResult = buildHeaderMap(splitResult.value);
        if (!mapResult.ok) {
          throw new InputError(`${filePath}: ${mapResult.error}`);
        }
        headerMap = mapResult.value;
        continue;
      }

      const rowResult = splitResult.ok
        ? validateRow(headerMap, splitResult.value)
        : splitResult;

      if (!rowResult.ok) {
        const message = `${filePath}:${String(lineNumber)}: ${rowResult.error}`;
        if (options.strict) {
          throw new StrictValidationError(message);
        }
        logger.warning(`Skipping invalid row (${message})`);
        rowsSkipped += 1;
        continue;
      }

      rows.push(rowResult.value);
    }
  } catch (err) {
    if (err instanceof InputError || err instanceof StrictValidationError) {
      throw err;
    }
    const message = err instanceof Error ? err.message : String(err);
    throw new InputError(`Failed to read '${filePath}': ${message}`);
  } finally {
    rl.close();
    stream.destroy();
  }

  if (headerMap === null) {
    throw new InputError(`${filePath}: file is empty (missing CSV header)`);
  }

  logger.info(
    `Loaded ${String(rows.length)} row(s) from ${filePath} (skipped ${String(rowsSkipped)})`,
  );
  return { filePath, rows, rowsSkipped };
}
