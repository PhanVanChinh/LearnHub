"""Test CRUD admin: khóa học, người dùng, ghi danh, thống kê, và phân quyền."""
import pytest


@pytest.fixture(scope="module")
def admin(client):
    r = client.post("/api/auth/login", json={"email": "admin@example.com", "password": "admin123"})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def user(client):
    r = client.post("/api/auth/register", json={"email": "user@test.vn", "full_name": "User", "password": "secret123"})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}, r.json()["user"]["id"]


NEW_COURSE = {
    "slug": "khoa-hoc-moi", "title": "Khóa học mới", "category": "video", "price": 0,
    "short": "Mô tả ngắn", "description": "Mô tả dài", "includes": ["A", "B"],
    "lessons": [{"title": "Bài 1", "duration": "10:00", "free": True}],
}


def test_requires_admin(client, user):
    headers, _ = user
    assert client.get("/api/admin/courses").status_code == 401
    assert client.get("/api/admin/courses", headers=headers).status_code == 403
    assert client.post("/api/admin/courses", json=NEW_COURSE, headers=headers).status_code == 403
    assert client.get("/api/admin/users", headers=headers).status_code == 403
    assert client.get("/api/admin/stats", headers=headers).status_code == 403


def test_stats(client, admin):
    s = client.get("/api/admin/stats", headers=admin).json()
    assert s["courses"] >= 20 and s["users"] >= 2 and s["admins"] >= 1
    assert s["free_courses"] + s["paid_courses"] == s["courses"]


def test_course_crud(client, admin):
    # create
    r = client.post("/api/admin/courses", json=NEW_COURSE, headers=admin)
    assert r.status_code == 201, r.text
    c = r.json()
    cid = c["id"]
    assert c["tags"] == ["video", "free"]  # tự thêm category + free
    assert c["enrollment_count"] == 0

    # slug trùng
    assert client.post("/api/admin/courses", json=NEW_COURSE, headers=admin).status_code == 409
    # slug sai định dạng
    assert client.post("/api/admin/courses", json={**NEW_COURSE, "slug": "Sai Slug"}, headers=admin).status_code == 422

    # public thấy được
    assert client.get("/api/courses/khoa-hoc-moi").status_code == 200

    # read + list + search
    assert client.get(f"/api/admin/courses/{cid}", headers=admin).json()["slug"] == "khoa-hoc-moi"
    lst = client.get("/api/admin/courses", params={"q": "khoa-hoc-moi"}, headers=admin).json()
    assert lst["total"] == 1 and lst["items"][0]["id"] == cid

    # update một phần: đổi giá → mất tag free
    r = client.patch(f"/api/admin/courses/{cid}", json={"price": 50000, "featured": True}, headers=admin)
    assert r.status_code == 200, r.text
    assert r.json()["price"] == 50000 and r.json()["featured"] is True and "free" not in r.json()["tags"]
    assert r.json()["title"] == "Khóa học mới"  # trường khác giữ nguyên

    # body rỗng
    assert client.patch(f"/api/admin/courses/{cid}", json={}, headers=admin).status_code == 400
    # đổi slug trùng với khóa khác
    other = client.get("/api/courses").json()[0]["slug"]
    assert client.patch(f"/api/admin/courses/{cid}", json={"slug": other}, headers=admin).status_code == 409

    # delete
    assert client.delete(f"/api/admin/courses/{cid}", headers=admin).status_code == 204
    assert client.get(f"/api/admin/courses/{cid}", headers=admin).status_code == 404
    assert client.get("/api/courses/khoa-hoc-moi").status_code == 404


def test_user_crud(client, admin, user):
    _, uid = user
    # list + search
    lst = client.get("/api/admin/users", params={"q": "user@test"}, headers=admin).json()
    assert lst["total"] == 1 and lst["items"][0]["id"] == uid and lst["items"][0]["is_active"] is True

    # create
    r = client.post("/api/admin/users", json={"email": "Mod@Test.vn", "full_name": "Mod", "password": "secret123", "role": "admin"}, headers=admin)
    assert r.status_code == 201, r.text
    mid = r.json()["id"]
    assert r.json()["email"] == "mod@test.vn" and r.json()["role"] == "admin"
    assert client.post("/api/admin/users", json={"email": "mod@test.vn", "full_name": "x", "password": "secret123"}, headers=admin).status_code == 409

    # đổi mật khẩu: thử trên mod, vì đổi mật khẩu thu hồi token cũ mà fixture `user` còn dùng ở các test sau
    r = client.patch(f"/api/admin/users/{mid}", json={"password": "newpass123"}, headers=admin)
    assert r.status_code == 200, r.text
    assert client.post("/api/auth/login", json={"email": "mod@test.vn", "password": "newpass123"}).status_code == 200

    # update: thăng quyền + khóa
    r = client.patch(f"/api/admin/users/{uid}", json={"role": "admin"}, headers=admin)
    assert r.status_code == 200 and r.json()["role"] == "admin"
    r = client.patch(f"/api/admin/users/{uid}", json={"role": "user", "is_active": False}, headers=admin)
    assert r.json()["role"] == "user" and r.json()["is_active"] is False
    assert client.post("/api/auth/login", json={"email": "user@test.vn", "password": "secret123"}).status_code == 403
    client.patch(f"/api/admin/users/{uid}", json={"is_active": True}, headers=admin)

    # không tự hạ quyền / tự khóa / tự xóa
    me = client.get("/api/auth/me", headers=admin).json()["id"]
    assert client.patch(f"/api/admin/users/{me}", json={"role": "user"}, headers=admin).status_code == 400
    assert client.patch(f"/api/admin/users/{me}", json={"is_active": False}, headers=admin).status_code == 400
    assert client.delete(f"/api/admin/users/{me}", headers=admin).status_code == 400

    # delete
    assert client.delete(f"/api/admin/users/{mid}", headers=admin).status_code == 204
    assert client.get(f"/api/admin/users/{mid}", headers=admin).status_code == 404


def test_enrollment_admin(client, admin, user):
    headers, uid = user
    paid = next(c for c in client.get("/api/courses").json() if c["price"] > 0)
    sold_before = paid["sold"]

    # admin cấp quyền khóa trả phí
    r = client.post("/api/admin/enrollments", json={"user_id": uid, "course_id": paid["id"]}, headers=admin)
    assert r.status_code == 201, r.text
    eid = r.json()["id"]
    assert r.json()["course_slug"] == paid["slug"] and r.json()["user_email"] == "user@test.vn"
    assert client.post("/api/admin/enrollments", json={"user_id": uid, "course_id": paid["id"]}, headers=admin).status_code == 409
    assert client.post("/api/admin/enrollments", json={"user_id": 9999, "course_id": paid["id"]}, headers=admin).status_code == 404

    # người dùng thấy khóa học trong "của tôi", sold tăng
    assert paid["slug"] in [c["slug"] for c in client.get("/api/courses/me/enrolled", headers=headers).json()]
    assert client.get(f"/api/admin/courses/{paid['id']}", headers=admin).json()["sold"] == sold_before + 1

    lst = client.get("/api/admin/enrollments", params={"user_id": uid}, headers=admin).json()
    assert lst["total"] == 1 and lst["items"][0]["id"] == eid

    # xóa ghi danh
    assert client.delete(f"/api/admin/enrollments/{eid}", headers=admin).status_code == 204
    assert client.delete(f"/api/admin/enrollments/{eid}", headers=admin).status_code == 404
    assert client.get("/api/courses/me/enrolled", headers=headers).json() == []
    assert client.get(f"/api/admin/courses/{paid['id']}", headers=admin).json()["sold"] == sold_before


def test_lesson_video_field(client, admin):
    body = {**NEW_COURSE, "slug": "khoa-co-video",
            "lessons": [{"title": "Bài 1", "duration": "10:00", "free": True, "video": "aircAruvnKk"},
                        {"title": "Bài 2", "duration": "12:00"}]}
    r = client.post("/api/admin/courses", json=body, headers=admin)
    assert r.status_code == 201, r.text
    lessons = r.json()["lessons"]
    assert lessons[0]["video"] == "aircAruvnKk" and lessons[1]["video"] is None
    # public detail cũng trả video
    assert client.get("/api/courses/khoa-co-video").json()["lessons"][0]["video"] == "aircAruvnKk"
    # ID sai định dạng (link đầy đủ / quá ngắn) → 422
    bad = {**body, "slug": "khoa-video-sai", "lessons": [{"title": "x", "duration": "1:00", "video": "https://youtu.be/aircAruvnKk"}]}
    assert client.post("/api/admin/courses", json=bad, headers=admin).status_code == 422
    client.delete(f"/api/admin/courses/{r.json()['id']}", headers=admin)


def test_publish(client, admin, user, monkeypatch):
    from app.config import settings
    from app.routers import admin as admin_router

    headers, _ = user
    assert client.post("/api/admin/publish", headers=headers).status_code == 403  # không phải admin

    # chưa cấu hình → status báo configured=False, POST 503
    monkeypatch.setattr(settings, "github_token", "")
    st = client.get("/api/admin/publish", headers=admin).json()
    assert st["configured"] is False and st["repo"] and "actions" in st["actions_url"]
    assert client.post("/api/admin/publish", headers=admin).status_code == 503

    # cấu hình + GitHub trả 204 → 200, đúng repo và event
    monkeypatch.setattr(settings, "github_token", "ghp_test")
    monkeypatch.setattr(settings, "github_repo", "Owner/Repo")
    calls = []

    class Resp:
        def __init__(self, code, text=""): self.status_code, self.text = code, text

    def fake_post(url, headers=None, json=None, timeout=None):
        calls.append((url, headers, json)); return Resp(204)
    monkeypatch.setattr(admin_router.httpx, "post", fake_post)
    r = client.post("/api/admin/publish", headers=admin)
    assert r.status_code == 200, r.text
    assert r.json()["configured"] is True and "build" in r.json()["detail"].lower()
    url, h, body = calls[0]
    assert url == "https://api.github.com/repos/Owner/Repo/dispatches"
    assert h["Authorization"] == "Bearer ghp_test" and body["event_type"] == "publish-courses"

    # GitHub từ chối → 502 kèm gợi ý
    monkeypatch.setattr(admin_router.httpx, "post", lambda *a, **k: Resp(403, "forbidden"))
    r = client.post("/api/admin/publish", headers=admin)
    assert r.status_code == 502 and "quyền" in r.json()["detail"]
