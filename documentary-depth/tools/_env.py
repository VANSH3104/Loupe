"""_env.py: run the tools with the Python that setup.sh prepared (runtime/venv), whatever `python3` means on this computer."""
import os, sys
PY = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "runtime", "venv", "bin", "python3")
if os.path.exists(PY) and os.path.realpath(sys.prefix) != os.path.realpath(os.path.join(os.path.dirname(PY), "..")):
    os.execv(PY, [PY] + sys.argv)
