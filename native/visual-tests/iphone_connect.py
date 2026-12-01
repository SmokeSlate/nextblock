"""Capture the disconnected screen on a clean, booted iPhone simulator.

The simulator must not have a saved WickCentral login.
"""

import json
import os
import subprocess
import sys
import time
from pathlib import Path


udid = sys.argv[1] if len(sys.argv) > 1 else ""
if not udid:
    raise SystemExit("Pass the clean iPhone simulator UDID.")

env = dict(os.environ, IDB_COMPANION_PATH="/opt/homebrew/bin/idb_companion")
out = Path(__file__).parent / "artifacts"
out.mkdir(exist_ok=True)

for _ in range(20):
    result = subprocess.run(
        ["/opt/homebrew/bin/idb", "ui", "describe-all", "--udid", udid],
        text=True, capture_output=True, timeout=45, env=env,
    )
    if result.returncode:
        time.sleep(0.5)
        continue
    nodes = json.loads(result.stdout)
    if any(item.get("AXLabel") == "Sign in with WickCentral" for item in nodes):
        break
    time.sleep(0.5)
else:
    raise AssertionError("Sign-in screen did not appear")

screen = next(item["frame"] for item in nodes if item.get("role") == "AXApplication")
labels = {item.get("AXLabel") for item in nodes}
assert "Connect your school account" in labels
assert "Tab Bar" not in labels
button = next(item["frame"] for item in nodes if item.get("AXLabel") == "Sign in with WickCentral")
assert button["x"] >= 0 and button["x"] + button["width"] <= screen["width"] + 1
subprocess.run(["xcrun", "simctl", "io", udid, "screenshot", str(out / "connect.png")],
               check=True, text=True, capture_output=True, timeout=45, env=env)
print("Disconnected screen passed. Screenshot is in", out)
