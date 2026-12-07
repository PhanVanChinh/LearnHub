"""Giới hạn 72 byte của bcrypt: mật khẩu dài phải bị từ chối 422 ở mọi cửa, không được thành 500."""
from app.passwords import MAX_BYTES, password_issues
from tests.test_delete_safety import _admin

LONG_LATIN = "Abc1" + "x" * 69          # 73 ký tự = 73 byte
LONG_VIET = "Mật1" + "ớ" * 40          # 44 ký tự nhưng ~85 byte
OK_72 = "Abc1" + "x" * 68              # đúng 72 byte: vẫn hợp lệ


def test_password_issues_counts_bytes():
    assert not password_issues(OK_72)
    assert any("ký tự" in m for m in password_issues(LONG_LATIN))
    assert len(LONG_VIET) <= 72 and len(LONG_VIET.encode()) > MAX_BYTES
    assert any("byte" in m for m in password_issues(LONG_VIET))


def test_long_passwords_rejected_with_422_everywhere(client):
    for pw in (LONG_LATIN, LONG_VIET):
        r = client.post("/api/auth/register", json={"email": "dai@example.com", "full_name": "Dài", "password": pw})
        assert r.status_code == 422, r.text
    # đăng ký bình thường rồi đổi sang mật khẩu dài → 422, không 500
    r = client.post("/api/auth/register", json={"email": "dai@example.com", "full_name": "Dài", "password": OK_72})
    assert r.status_code == 201, r.text
    h = {"Authorization": f"Bearer {r.json()['access_token']}"}
    r = client.post("/api/auth/change-password", json={"current_password": OK_72, "new_password": LONG_VIET}, headers=h)
    assert r.status_code == 422, r.text
    # admin đặt mật khẩu cho user cũng đi qua cùng quy tắc
    admin = _admin(client)
    uid = client.get("/api/auth/me", headers=h).json()["id"]
    r = client.patch(f"/api/admin/users/{uid}", json={"password": LONG_LATIN}, headers=admin)
    assert r.status_code == 422, r.text


def test_admin_set_password_revokes_existing_sessions(client):
    """Admin đặt lại mật khẩu (vd tài khoản bị chiếm) → token/refresh cũ của user hết dùng được, mật khẩu mới đăng nhập được ngay."""
    r = client.post("/api/auth/register", json={"email": "bichiem@example.com", "full_name": "Bị chiếm", "password": OK_72})
    assert r.status_code == 201, r.text
    old = {"Authorization": f"Bearer {r.json()['access_token']}"}
    old_refresh = r.json()["refresh_token"]
    assert client.get("/api/auth/me", headers=old).status_code == 200
    admin = _admin(client)
    uid = client.get("/api/auth/me", headers=old).json()["id"]
    r = client.patch(f"/api/admin/users/{uid}", json={"password": "MatKhauMoi2025"}, headers=admin)
    assert r.status_code == 200, r.text
    assert client.get("/api/auth/me", headers=old).status_code == 401
    client.cookies.clear()
    assert client.post("/api/auth/refresh", json={"refresh_token": old_refresh}).status_code == 401
    r = client.post("/api/auth/login", json={"email": "bichiem@example.com", "password": "MatKhauMoi2025"})
    assert r.status_code == 200, r.text
