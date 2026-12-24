"""Tiền xử lý ảnh GIỐNG HỆT những gì ứng dụng làm trước khi gửi ảnh lên backend
(frontend/src/utils/image.ts): thu nhỏ để cạnh dài ≤ 1280 px, nén JPEG chất lượng 0.75, bỏ EXIF.

Mọi ảnh huấn luyện (cả thật lẫn AI) và mọi ảnh lúc suy luận đều đi qua hàm này. Nếu bỏ qua, ảnh AI
(thường PNG, kích thước tròn 512/1024) và ảnh thật (thường JPEG từ máy ảnh) khác nhau ngay ở định
dạng, và mô hình sẽ học cái lối tắt đó thay vì dấu vết của ảnh AI — ra số liệu đẹp nhưng vô dụng
với ảnh người dân chụp trong app.
"""

from __future__ import annotations

import io

from PIL import Image, UnidentifiedImageError

MAX_EDGE = 1280
JPEG_QUALITY = 75  # = 0.75 của canvas.toBlob ở frontend
# Chặn "bom giải nén": ảnh nhỏ trên đĩa nhưng mở ra hàng trăm triệu điểm ảnh làm tràn RAM.
MAX_INPUT_PIXELS = 60_000_000


# Nén JPEG ngẫu nhiên TRƯỚC cho ảnh AI lúc làm tập huấn luyện (xem jpeg_history).
JPEG_PREPASS_MIN_QUALITY = 60
JPEG_PREPASS_MAX_QUALITY = 98


class ImageRejected(ValueError):
    """Dữ liệu không phải ảnh hợp lệ hoặc quá lớn để xử lý an toàn."""


def target_size(w: int, h: int, max_edge: int = MAX_EDGE) -> tuple[int, int]:
    """Giống tinhKichThuocMoi ở frontend: chỉ thu nhỏ, không bao giờ phóng to."""
    longest = max(w, h)
    if longest <= max_edge:
        return w, h
    ratio = max_edge / longest
    return round(w * ratio), round(h * ratio)


def _open_checked(data: bytes) -> Image.Image:
    try:
        img = Image.open(io.BytesIO(data))
        w, h = img.size  # chỉ đọc tiêu đề, chưa giải mã toàn bộ điểm ảnh
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise ImageRejected("không phải ảnh hợp lệ") from exc
    if w * h > MAX_INPUT_PIXELS:
        raise ImageRejected("ảnh có quá nhiều điểm ảnh")
    return img


def normalize_like_app(data: bytes) -> bytes:
    """Trả về byte JPEG đã chuẩn hoá. Ném ImageRejected nếu không phải ảnh dùng được."""
    img = _open_checked(data)
    try:
        img = img.convert("RGB")  # bỏ kênh alpha/bảng màu; ảnh trong suốt không có trong app
        size = target_size(*img.size)
        if size != img.size:
            img = img.resize(size, Image.Resampling.BILINEAR)
    except (OSError, ValueError, Image.DecompressionBombError) as exc:
        raise ImageRejected("không giải mã được ảnh") from exc
    out = io.BytesIO()
    img.save(out, "JPEG", quality=JPEG_QUALITY)  # không truyền exif= → không mang EXIF sang
    return out.getvalue()


def decode_normalized(data: bytes) -> Image.Image:
    """Ảnh RGB sau khi đã chuẩn hoá — đầu vào cho bộ trích đặc trưng."""
    img = Image.open(io.BytesIO(normalize_like_app(data)))
    img.load()
    return img


def quality_for(sha256_hex: str) -> int:
    """Chất lượng JPEG ngẫu nhiên nhưng cố định theo nội dung ảnh (tái lập được giữa các lần chạy)."""
    span = JPEG_PREPASS_MAX_QUALITY - JPEG_PREPASS_MIN_QUALITY + 1
    return JPEG_PREPASS_MIN_QUALITY + int(sha256_hex[-8:], 16) % span


def jpeg_history(data: bytes, quality: int) -> bytes:
    """Nén ảnh thành JPEG chất lượng `quality` để nó có "lịch sử JPEG".

    Ảnh thật (ImageNet, COCO, Places…) vốn là JPEG nên đã mang dấu vết nén; ảnh AI trong GenImage là PNG
    chưa từng nén. Nếu không xử lý, mô hình có thể học "đã qua nén JPEG = ảnh thật" — lối tắt vô dụng
    với ảnh người dân gửi (ảnh AI lan truyền trên mạng cũng đã bị nén). Chỉ dùng cho ảnh AI lúc làm tập
    huấn luyện, không dùng lúc suy luận."""
    img = _open_checked(data).convert("RGB")
    out = io.BytesIO()
    img.save(out, "JPEG", quality=quality)
    return out.getvalue()
