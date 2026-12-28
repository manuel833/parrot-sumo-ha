#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-only
"""Compatibility entry point; the app and CLI share the same installer."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "parrot_sumo"))
import wifi_installer
if __name__ == "__main__":
    wifi_installer.cli()
else:
    sys.modules[__name__] = wifi_installer
