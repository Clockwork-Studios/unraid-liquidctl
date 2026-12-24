#!/bin/bash
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
PYTHON=${PYTHON:-python3}
"$PYTHON" -m pip install -r "$ROOT/build/openkraken-requirements.txt"
export PYTHONPATH="$ROOT/vendor${PYTHONPATH:+:$PYTHONPATH}"
cd "$ROOT"
"$PYTHON" -m PyInstaller --clean --noconfirm --onefile --name openkraken \
  --collect-all liquidctl --collect-all usb --hidden-import hid --hidden-import hidraw \
  --add-binary "/usr/lib/x86_64-linux-gnu/libusb-1.0.so.0:." \
  --add-data "$ROOT/vendor/openkraken/resources:openkraken/resources" \
  "$ROOT/build/openkraken_entry.py"

"$ROOT/dist/openkraken" selftest
