import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

os.environ.setdefault("DB_PATH", "/tmp/foodbridge.db")
os.environ.setdefault("VITE_API_BASE", "/api")

from backend.main import app

handler = app
