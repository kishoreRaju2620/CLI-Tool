"""CLI orchestration and console entrypoint."""

from __future__ import annotations

import asyncio
import os
import sys
from collections.abc import Mapping, Sequence
from typing import TextIO

from ad_report.config import resolve_cli_action
from ad_report.logger import configure_logger
from ad_report.models import AdReportError
from ad_report.parser import load_click_files
from ad_report.report import build_report, format_json, format_table


def run_cli(
    argv: Sequence[str] | None = None,
    *,
    stdout: TextIO | None = None,
    stderr: TextIO | None = None,
    env: Mapping[str, str] | None = None,
) -> int:
    """Execute the ad-report CLI and return its process exit code."""
    out = stdout if stdout is not None else sys.stdout
    err = stderr if stderr is not None else sys.stderr
    environ = env if env is not None else os.environ
    args = sys.argv[1:] if argv is None else argv

    try:
        action = resolve_cli_action(args, environ)
        if isinstance(action, str):
            out.write(action)
            return 0

        logger = configure_logger(action.log_level, stream=err)
        file_results = asyncio.run(
            load_click_files(action.files, strict=action.strict, logger=logger)
        )
        report = build_report(file_results, action.sort)
        output = format_json(report) if action.format == "json" else format_table(report)
        out.write(f"{output}\n")
        return 0
    except AdReportError as exc:
        err.write(f"ERROR: {exc}\n")
        return exc.exit_code
    except Exception as exc:
        err.write(f"ERROR: Unexpected failure: {exc}\n")
        return 1


def main() -> None:
    """Console script entrypoint."""
    raise SystemExit(run_cli())
