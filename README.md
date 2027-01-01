# ad-report

Track 2 CLI tool built twice—once in **Python** and once in **TypeScript**—against the shared [SPEC.md](SPEC.md). Both implementations aggregate ad-click CSV files into identical per-campaign reports.

## Layout

```text
.
├── SPEC.md                 # Shared CLI contract, schema, and metrics
├── sample-data/            # Sample valid, empty, and malformed CSV inputs
├── python/                 # Python 3.13 implementation (src/, tests/, pyproject.toml)
├── typescript/             # Node 24 TypeScript implementation (src/, tests/, package.json)
└── .github/workflows/ci.yml
```

## Python

```sh
cd python
python -m venv .venv
source .venv/bin/activate   # Windows PowerShell: .venv\Scripts\Activate.ps1
pip install -e ".[dev]"
```

Run against the sample CSV:

```sh
ad-report ../sample-data/clicks_valid.csv
```

Verify checks:

```sh
ruff check src tests
ruff format --check src tests
mypy src tests
pytest
```

## TypeScript

```sh
cd typescript
npm ci
npm run build
```

Run against the sample CSV:

```sh
npm start -- ../sample-data/clicks_valid.csv
```

Verify checks (`typecheck`, `lint`, `format:check`, `build`, `test`):

```sh
npm run check
```

## Specification

See [SPEC.md](SPEC.md) for CLI flags (`--format`, `--sort`, `--strict`), environment variables (`AD_REPORT_FORMAT`, `AD_REPORT_LOG_LEVEL`), CSV validation rules, JSON schema, and exit codes.
