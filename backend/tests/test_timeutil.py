"""utcnow(): UTC naive, thay datetime.utcnow() (deprecated từ Python 3.12)."""
import re
import warnings
from datetime import datetime, timezone
from pathlib import Path

from app import models
from app.timeutil import utcnow


def test_utcnow_is_naive_utc():
    with warnings.catch_warnings():
        warnings.simplefilter("error", DeprecationWarning)  # Python 3.12+: datetime.utcnow() sẽ ném ở đây
        now = utcnow()
    assert now.tzinfo is None
    real = datetime.now(timezone.utc).replace(tzinfo=None)
    assert abs((real - now).total_seconds()) < 2


def test_model_defaults_use_helper():
    for col in (models.User.created_at, models.Order.created_at, models.RefreshToken.created_at):
        fn = col.default.arg
        assert getattr(fn, "__wrapped__", fn) is utcnow  # SQLAlchemy bọc callable default


def test_app_does_not_call_deprecated_utcnow():
    """Chặn datetime.utcnow()/utcfromtimestamp() quay lại backend/app (Python 3.12 cảnh báo, bản sau sẽ bỏ)."""
    app_dir = Path(models.__file__).parent
    bad = [f"{p.relative_to(app_dir)}:{i}" for p in app_dir.rglob("*.py") if p.name != "timeutil.py"
           for i, line in enumerate(p.read_text(encoding="utf-8").splitlines(), 1)
           if re.search(r"datetime\.(utcnow|utcfromtimestamp)\(", line) and not line.lstrip().startswith("#")]
    assert bad == [], f"dùng app.timeutil.utcnow() thay cho: {bad}"
