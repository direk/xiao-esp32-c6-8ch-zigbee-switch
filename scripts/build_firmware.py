"""Build the single universal firmware for both runtime-selectable antennas."""
import argparse
import hashlib
import os
from pathlib import Path
import re
import subprocess
import sys


def build_all(root, idf_path):
    firmware = root / "firmware"
    idf = idf_path / "tools/idf.py"
    if not idf.is_file():
        raise SystemExit("ESP-IDF not found; activate export.sh or pass --idf-path")
    build = firmware / "build/universal"
    defaults_hash = hashlib.sha256((firmware / "sdkconfig.defaults").read_bytes()).hexdigest()
    stamp = build / ".defaults.sha256"
    if not stamp.is_file() or stamp.read_text() != defaults_hash:
        (build / "sdkconfig").unlink(missing_ok=True)
    version = re.search(r'set\(PROJECT_VER "([^"]+)"\)', (firmware / 'CMakeLists.txt').read_text()).group(1)
    print(f"Building universal {version}", flush=True)
    subprocess.run([
        sys.executable, str(idf), "-C", str(firmware), "-B", str(build),
        "-D", "IDF_TARGET=esp32c6", "-D", f"SDKCONFIG={build / 'sdkconfig'}",
        "-D", f"PROJECT_VER={version}", "reconfigure", "build",
    ], check=True)
    stamp.write_text(defaults_hash)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--idf-path", type=Path, default=os.environ.get("IDF_PATH"))
    args = parser.parse_args()
    if args.idf_path is None:
        parser.error("Activate ESP-IDF export.sh or pass --idf-path")
    build_all(Path(__file__).resolve().parents[1], args.idf_path.resolve())
