# `ad-report` CLI — Shared Specification

A small production-grade CLI built twice—once in **Python** and once in **TypeScript**—to produce identical per-campaign reports from ad-click CSV files.

## 1. Command Interface

```text
ad-report <file.csv> [more.csv ...] [--format table|json] [--sort campaign|clicks|cost|conversions|cpa] [--strict]
```

| Option | Env var fallback | Default | Description |
| --- | --- | --- | --- |
| `<files...>` | — | required | One or more CSV paths to aggregate |
| `--format` | `AD_REPORT_FORMAT` | `table` | Output format (`table` or `json`) |
| `--sort` | — | `campaign` | `campaign` ascending; numeric metrics descending (`null` CPA last) |
| `--strict` | — | `false` | Abort on the first invalid row (exit `2`) instead of skipping |
| *(logging)* | `AD_REPORT_LOG_LEVEL` | `WARNING` | `DEBUG`, `INFO`, `WARNING`, or `ERROR` |

## 2. Streams & Exit Codes

- **`stdout`**: Report output only (pipe-friendly; valid JSON when `--format json`).
- **`stderr`**: Structured logs, skipped-row warnings, and error messages.
- **Exit codes**:
  - `0` — Success
  - `1` — CLI usage, config/env, file I/O, or missing CSV header error
  - `2` — Row validation failure in `--strict` mode

## 3. Input CSV Schema

Required header columns (order-independent; extra columns ignored):

```csv
date,campaign,clicks,cost_usd,conversions
```

| Column | Rule |
| --- | --- |
| `date` | Valid calendar date in `YYYY-MM-DD` format |
| `campaign` | Non-empty string after trimming whitespace |
| `clicks` | Integer `>= 0` |
| `cost_usd` | Finite number `>= 0` |
| `conversions` | Integer `>= 0` and `<= clicks` |

Blank lines are ignored. Empty file (missing header) is an exit-`1` error. A file with a valid header and zero data rows succeeds with an empty report.

## 4. Aggregation & Metrics

Per `campaign`:
- `clicks`: sum of `clicks`
- `cost_usd`: sum of `cost_usd` (rounded to 2 decimals in output)
- `conversions`: sum of `conversions`
- `cpc`: `cost_usd / clicks` (4 decimals), or `null` if `clicks == 0`
- `cvr`: `conversions / clicks` (4 decimals), or `null` if `clicks == 0`
- `cpa`: `cost_usd / conversions` (2 decimals), or `null` if `conversions == 0`

JSON output shape:

```json
{
  "rows_processed": 6,
  "rows_skipped": 0,
  "totals": {
    "clicks": 350,
    "cost_usd": 175.5,
    "conversions": 21
  },
  "campaigns": [
    {
      "campaign": "spring_launch",
      "clicks": 200,
      "cost_usd": 100.5,
      "conversions": 12,
      "cpc": 0.5025,
      "cvr": 0.06,
      "cpa": 8.38
    }
  ]
}
```

## 5. Why Each Track 2 Concept Is Here (No Forced Bloat)

| Track 2 Topic | Python | TypeScript |
| --- | --- | --- |
| Layout & tooling | `src/` layout, `pyproject.toml`, `.venv`, `ruff`, `mypy`, `pytest` | ESM (`"type": "module"`), `strict: true`, `eslint`, `prettier`, `node:test` |
| Types & validation | `dataclass` for domain aggregates + `pydantic` for CSV row/config validation | Interfaces, discriminated unions & narrowing (`ParseResult`), generics for sorting/reporting |
| Streaming & idioms | Generator + context manager for row-by-row CSV reading | `async`/`await` + `readline` stream for line-by-line reading |
| Concurrency | `asyncio` + `to_thread` when reading multiple CSV files | `Promise.all` when reading multiple CSV files |
| Ops hygiene | `logging` to `stderr`, custom exception hierarchy, env-var config | Typed error classes, logger writing to `stderr`, env-var config |
