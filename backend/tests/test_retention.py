"""Dọn dữ liệu cũ: nhật ký > 1 năm, AI Check > 90 ngày, quiz giữ 20 lần gần nhất + lần tốt nhất, refresh token hết hạn/đã thu hồi."""
import asyncio
from datetime import timedelta

from app import retention
from app.database import SessionLocal
from app.models import AiCheckRun, AuditLog, Course, QuizAttempt, RefreshToken, User
from app.retention import QUIZ_KEEP_PER_LESSON, REVOKED_TOKEN_KEEP_DAYS, purge_old_data
from app.timeutil import utcnow


def test_purge_old_data(client):
    db = SessionLocal()
    try:
        now = utcnow()
        user = db.query(User).filter_by(email="admin@example.com").first()
        course = db.query(Course).first()
        db.add_all([
            AuditLog(actor_id=user.id, action="x.old", target_type="t", target_id="1", summary="cũ", created_at=now - timedelta(days=400)),
            AuditLog(actor_id=user.id, action="x.new", target_type="t", target_id="2", summary="mới", created_at=now - timedelta(days=10)),
            AiCheckRun(user_id=user.id, chars=1, words=1, ai_score=1, confidence="low", created_at=now - timedelta(days=100)),
            AiCheckRun(user_id=user.id, chars=1, words=1, ai_score=1, confidence="low", created_at=now - timedelta(days=1)),
        ])
        # 25 lần làm cùng bài; lần thứ 2 (cũ) đạt 100% → phải được giữ
        for i in range(25):
            db.add(QuizAttempt(user_id=user.id, course_id=course.id, lesson_index=0, lesson_id="retn0001",
                               score=1, total=1, percent=100 if i == 1 else 10, passed=i == 1))
        db.commit()

        out = purge_old_data(db, now)
        assert out["audit_logs"] >= 1 and out["ai_check_runs"] >= 1 and out["quiz_attempts"] == 25 - QUIZ_KEEP_PER_LESSON - 1
        assert db.query(AuditLog).filter_by(action="x.old").count() == 0 and db.query(AuditLog).filter_by(action="x.new").count() == 1
        left = db.query(QuizAttempt).filter_by(user_id=user.id, lesson_id="retn0001").all()
        assert len(left) == QUIZ_KEEP_PER_LESSON + 1 and max(a.percent for a in left) == 100
        assert purge_old_data(db, now)["quiz_attempts"] == 0  # chạy lại không xóa thêm
    finally:
        db.close()


def test_purge_refresh_tokens_expired_or_long_revoked(client):
    db = SessionLocal()
    try:
        now = utcnow()
        uid = db.query(User).filter_by(email="admin@example.com").first().id
        live = now + timedelta(days=20)
        db.add_all([
            RefreshToken(jti="rt-expired", family="f", user_id=uid, expires_at=now - timedelta(minutes=1)),
            RefreshToken(jti="rt-revoked-old", family="f", user_id=uid, expires_at=live, revoked_at=now - timedelta(days=REVOKED_TOKEN_KEEP_DAYS + 1), replaced_by="x"),
            RefreshToken(jti="rt-revoked-new", family="f", user_id=uid, expires_at=live, revoked_at=now - timedelta(days=1), replaced_by="x"),
            RefreshToken(jti="rt-live", family="f", user_id=uid, expires_at=live),
        ])
        db.commit()
        assert purge_old_data(db, now)["refresh_tokens"] == 2
        left = {r.jti for r in db.query(RefreshToken).filter(RefreshToken.jti.like("rt-%")).all()}
        assert left == {"rt-revoked-new", "rt-live"}  # mới thu hồi: giữ để còn phát hiện bị dùng lại
    finally:
        db.close()


def test_purge_periodically_runs_and_survives_errors(monkeypatch):
    calls = []

    def fake_purge(db):
        calls.append(1)
        if len(calls) == 1:
            raise RuntimeError("DB tạm mất kết nối")
        return {"ok": 1}

    monkeypatch.setattr(retention, "purge_old_data", fake_purge)

    async def run():
        task = asyncio.create_task(retention.purge_periodically(interval=0.01))
        for _ in range(200):
            await asyncio.sleep(0.01)
            if len(calls) >= 2:
                break
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass

    asyncio.run(run())
    assert len(calls) >= 2  # lỗi ở lần đầu không làm chết vòng lặp
