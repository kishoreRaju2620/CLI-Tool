"""CLI argument parsing and environment variable fallback configuration."""

from __future__ import annotations

import argparse
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import NoReturn

from ad_report.models import CliConfig, ConfigError, LogLevel, OutputFormat, SortField

VALID_FORMATS: frozenset[str] = frozenset({"table", "json"})
VALID_SORTS: frozenset[str] = frozenset({"campaign", "clicks", "cost", "conversions", "cpa"})
VALID_LOG_LEVELS: frozenset[str] = frozenset({"DEBUG", "INFO", "WARNING", "ERROR"})


class _CliArgumentParser(argparse.ArgumentParser):
    def error(self, message: str) -> NoReturn:
        raise ConfigError(message)


def build_parser() -> argparse.ArgumentParser:
    """Construct the argparse parser for ad-report."""
    parser = _CliArgumentParser(
        prog="ad-report",
        description="Aggregate ad-click CSV files into per-campaign reports.",
        add_help=False,
    )
    parser.add_argument("files", nargs="*", metavar="file.csv", help="CSV file paths to aggregate")
    parser.add_argument(
        "--format",
        dest="format",
        default=None,
        metavar="table|json",
        help="Output format (env: AD_REPORT_FORMAT, default: table)",
    )
    parser.add_argument(
        "--sort",
        dest="sort",
        default=None,
        metavar="field",
        help="Sort by campaign|clicks|cost|conversions|cpa (default: campaign)",
    )
    parser.add_argument(
        "--strict",
        action="store_true",
        default=False,
        help="Fail with exit code 2 on the first invalid row",
    )
    parser.add_argument(
        "-h",
        "--help",
        action="store_true",
        default=False,
        help="Show this help message and exit",
    )
    return parser


def _parse_format(raw: str, source: str) -> OutputFormat:
    normalized = raw.strip().lower()
    if normalized not in VALID_FORMATS:
        raise ConfigError(f"Invalid {source} '{raw}'. Expected one of: table, json.")
    return normalized  # type: ignore[return-value]


def _parse_sort(raw: str) -> SortField:
    normalized = raw.strip().lower()
    if normalized not in VALID_SORTS:
        raise ConfigError(
            f"Invalid --sort '{raw}'. Expected one of: campaign, clicks, cost, conversions, cpa."
        )
    return normalized  # type: ignore[return-value]


def _parse_log_level(raw: str) -> LogLevel:
    normalized = raw.strip().upper()
    if normalized not in VALID_LOG_LEVELS:
        raise ConfigError(
            f"Invalid AD_REPORT_LOG_LEVEL '{raw}'. Expected one of: DEBUG, INFO, WARNING, ERROR."
        )
    return normalized  # type: ignore[return-value]


def resolve_cli_action(
    argv: Sequence[str],
    env: Mapping[str, str],
) -> CliConfig | str:
    """Parse argv and env into a CliConfig, or return help text if --help was passed."""
    parser = build_parser()
    args = parser.parse_args(list(argv))

    if args.help:
        return parser.format_help()

    if not args.files:
        raise ConfigError("Missing required CSV file path. Run with --help for usage.")

    if args.format is not None:
        output_format = _parse_format(args.format, "--format")
    elif "AD_REPORT_FORMAT" in env:
        output_format = _parse_format(env["AD_REPORT_FORMAT"], "AD_REPORT_FORMAT")
    else:
        output_format = "table"

    sort_field: SortField = _parse_sort(args.sort) if args.sort is not None else "campaign"
    log_level: LogLevel = (
        _parse_log_level(env["AD_REPORT_LOG_LEVEL"]) if "AD_REPORT_LOG_LEVEL" in env else "WARNING"
    )

    return CliConfig(
        files=tuple(Path(p) for p in args.files),
        format=output_format,
        sort=sort_field,
        strict=bool(args.strict),
        log_level=log_level,
    )
