"""utcnow(): UTC naive, thay datetime.utcnow() (deprecated từ Python 3.12)."""
import warnings
from datetime import datetime, timezone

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
