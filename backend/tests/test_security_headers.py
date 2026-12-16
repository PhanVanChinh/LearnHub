"""Header bảo mật trên mọi phản hồi backend (JSON, lỗi, ảnh /api/media, /docs); HSTS chỉ khi chạy sau HTTPS."""
from app.config import settings

EXPECTED = {
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
}


def _check(r):
    for k, v in EXPECTED.items():
        assert r.headers.get(k) == v, (r.url, k, dict(r.headers))


def test_headers_on_json_error_and_docs(client, monkeypatch):
    monkeypatch.setattr(settings, "cookie_secure", False)
    _check(client.get("/api/health"))
    _check(client.get("/api/courses"))
    _check(client.get("/api/admin/stats"))  # 401
    _check(client.get("/api/khong-ton-tai"))  # 404
    _check(client.post("/api/auth/login", json={"email": "x"}))  # 422 (handler tuỳ chỉnh)
    _check(client.get("/docs"))
    _check(client.get("/api/media/khong-co.png"))
    assert "strict-transport-security" not in client.get("/api/health").headers


def test_hsts_only_behind_https(client, monkeypatch):
    monkeypatch.setattr(settings, "cookie_secure", True)
    r = client.get("/api/health")
    assert r.headers["strict-transport-security"] == "max-age=31536000; includeSubDomains"
    _check(r)


def test_cors_still_works_with_security_headers(client):
    origin = settings.cors_origin_list[0]
    r = client.options("/api/courses", headers={"Origin": origin, "Access-Control-Request-Method": "GET"})
    assert r.status_code == 200 and r.headers.get("access-control-allow-origin") == origin
    r = client.get("/api/courses", headers={"Origin": origin})
    assert r.headers.get("access-control-allow-origin") == origin
    _check(r)
