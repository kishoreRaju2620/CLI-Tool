"""Tests for CLI interface, streams, env fallbacks, and exit codes."""

from __future__ import annotations

import io
import json
from pathlib import Path

from ad_report.cli import run_cli

SAMPLE_DIR = Path(__file__).resolve().parents[2] / "sample-data"


def test_help_writes_to_stdout_and_exits_0() -> None:
    out = io.StringIO()
    err = io.StringIO()

    code = run_cli(["--help"], stdout=out, stderr=err, env={})

    assert code == 0
    assert "usage:" in out.getvalue()
    assert err.getvalue() == ""


def test_missing_file_arg_exits_1() -> None:
    out = io.StringIO()
    err = io.StringIO()

    code = run_cli([], stdout=out, stderr=err, env={})

    assert code == 1
    assert out.getvalue() == ""
    assert "Missing required CSV file path" in err.getvalue()


def test_env_format_fallback_and_cli_override() -> None:
    out_env = io.StringIO()
    err_env = io.StringIO()
    code_env = run_cli(
        [str(SAMPLE_DIR / "clicks_valid.csv")],
        stdout=out_env,
        stderr=err_env,
        env={"AD_REPORT_FORMAT": "json"},
    )
    assert code_env == 0
    parsed = json.loads(out_env.getvalue())
    assert parsed["rows_processed"] == 6
    assert parsed["rows_skipped"] == 0
    assert err_env.getvalue() == ""

    out_override = io.StringIO()
    err_override = io.StringIO()
    code_override = run_cli(
        [str(SAMPLE_DIR / "clicks_valid.csv"), "--format", "table"],
        stdout=out_override,
        stderr=err_override,
        env={"AD_REPORT_FORMAT": "invalid"},
    )
    assert code_override == 0
    assert "Campaign" in out_override.getvalue()


def test_invalid_config_and_env_exit_1() -> None:
    cases = [
        (["a.csv", "--format", "xml"], {}),
        (["a.csv", "--sort", "unknown"], {}),
        (["a.csv"], {"AD_REPORT_FORMAT": "yaml"}),
        (["a.csv"], {"AD_REPORT_LOG_LEVEL": "TRACE"}),
        (["--unknown-flag", "a.csv"], {}),
    ]
    for argv, env in cases:
        out = io.StringIO()
        err = io.StringIO()
        assert run_cli(argv, stdout=out, stderr=err, env=env) == 1
        assert out.getvalue() == ""
        assert err.getvalue().startswith("ERROR:")


def test_json_stdout_clean_and_warnings_on_stderr() -> None:
    out = io.StringIO()
    err = io.StringIO()

    code = run_cli(
        [str(SAMPLE_DIR / "clicks_malformed.csv"), "--format", "json"],
        stdout=out,
        stderr=err,
        env={"AD_REPORT_LOG_LEVEL": "INFO"},
    )

    assert code == 0
    payload = json.loads(out.getvalue())
    assert payload["rows_processed"] == 3
    assert payload["rows_skipped"] == 6
    assert "WARNING: Skipping invalid row" in err.getvalue()
    assert "INFO: Loaded 3 row(s)" in err.getvalue()


def test_strict_mode_exits_2() -> None:
    out = io.StringIO()
    err = io.StringIO()

    code = run_cli(
        [str(SAMPLE_DIR / "clicks_malformed.csv"), "--strict"],
        stdout=out,
        stderr=err,
        env={},
    )

    assert code == 2
    assert out.getvalue() == ""
    assert err.getvalue().startswith("ERROR:")


def test_multi_file_aggregation_and_sorting() -> None:
    out = io.StringIO()
    err = io.StringIO()

    code = run_cli(
        [
            str(SAMPLE_DIR / "clicks_valid.csv"),
            str(SAMPLE_DIR / "clicks_empty.csv"),
            "--format",
            "json",
            "--sort",
            "cpa",
        ],
        stdout=out,
        stderr=err,
        env={},
    )

    assert code == 0
    payload = json.loads(out.getvalue())
    assert payload["rows_processed"] == 6
    assert [c["campaign"] for c in payload["campaigns"]] == [
        "retargeting",
        "winter_promo",
        "brand_search",
    ]
