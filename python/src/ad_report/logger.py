"""Logging setup directed strictly to stderr."""

from __future__ import annotations

import logging
import sys
from typing import TextIO

from ad_report.models import LogLevel

LOGGER_NAME = "ad_report"


def configure_logger(level: LogLevel, stream: TextIO | None = None) -> logging.Logger:
    """Configure and return the package logger writing only to stderr (or given stream)."""
    logger = logging.getLogger(LOGGER_NAME)
    logger.setLevel(level)
    logger.propagate = False

    logger.handlers.clear()
    handler = logging.StreamHandler(stream if stream is not None else sys.stderr)
    handler.setLevel(level)
    handler.setFormatter(logging.Formatter("%(levelname)s: %(message)s"))
    logger.addHandler(handler)
    return logger
