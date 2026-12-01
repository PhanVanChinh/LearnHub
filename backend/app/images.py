"""Ảnh bìa khóa học: thu nhỏ và nén lúc tải lên.

Admin hay chọn ảnh chụp màn hình / ảnh gốc 3–5 MB, trong khi thẻ khóa học chỉ hiển thị vài trăm px và trang chi tiết tối đa ~800px.
Lưu bản WebP cạnh dài tối đa MAX_SIDE → mỗi ảnh còn vài chục–trăm KB, trang danh sách 12 khóa không phải tải hàng chục MB.
"""
import io

from PIL import Image, ImageOps, UnidentifiedImageError

MAX_SIDE = 1280
QUALITY = 82


def shrink_cover(data: bytes) -> bytes:
    """Trả ảnh WebP đã xoay đúng theo EXIF, cạnh dài tối đa MAX_SIDE (ảnh nhỏ hơn giữ nguyên kích thước).
    Ném ValueError khi dữ liệu không phải ảnh đọc được (file hỏng, đổi đuôi, ảnh quá lớn kiểu "bom giải nén")."""
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
        img = ImageOps.exif_transpose(img) or img
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError) as e:
        raise ValueError("File ảnh hỏng hoặc không đọc được") from e
    if img.mode not in ("RGB", "RGBA"):
        img = img.convert("RGBA" if img.mode in ("P", "LA", "PA") or "transparency" in img.info else "RGB")
    img.thumbnail((MAX_SIDE, MAX_SIDE))
    out = io.BytesIO()
    img.save(out, "WEBP", quality=QUALITY, method=4)
    return out.getvalue()
