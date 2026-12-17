"""Production + cấu hình mặc định: backend phải dừng TRƯỚC khi seed, để admin/admin123 không bao giờ được ghi vào DB.

Không dùng fixture client (lifespan đã chạy với cấu hình thường) mà tự mở TestClient trên DB trống.
"""
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.database import Base, SessionLocal, engine
from app.main import app
from app.models import User


def test_production_default_admin_password_stops_before_seed(monkeypatch):
    monkeypatch.setattr(settings, "app_env", "production")
    monkeypatch.setattr(settings, "admin_password", "admin123")
    Base.metadata.drop_all(bind=engine)
    try:
        with pytest.raises(RuntimeError) as ei:
            with TestClient(app):
                pass
        assert "ADMIN_PASSWORD" in str(ei.value)
        db = SessionLocal()
        try:
            assert db.query(User).count() == 0  # chưa seed → DB không có admin yếu, deploy sau với mật khẩu mạnh sẽ chạy
        finally:
            db.close()
    finally:
        Base.metadata.drop_all(bind=engine)
