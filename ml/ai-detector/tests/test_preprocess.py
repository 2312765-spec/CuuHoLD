"""Tiền xử lý phải KHỚP với frontend (frontend/src/utils/image.ts): cạnh dài ≤ 1280 px, JPEG
chất lượng 0.75, xoá EXIF. Cả ảnh thật lẫn ảnh AI trong tập huấn luyện đều đi qua đúng bước này —
nếu không, mô hình học nhầm "đuôi PNG / kích thước lớn" thay vì dấu vết của ảnh AI."""

import io

import numpy as np
import pytest
from PIL import Image

from ai_detector import preprocess
from ai_detector.preprocess import ImageRejected, decode_normalized, normalize_like_app, target_size


def _png(w: int, h: int, mode: str = "RGBA") -> bytes:
    buf = io.BytesIO()
    Image.new(mode, (w, h), (30, 120, 200, 255) if mode == "RGBA" else (30, 120, 200)).save(buf, "PNG")
    return buf.getvalue()


@pytest.mark.parametrize(
    ("w", "h", "expected"),
    [
        (4000, 3000, (1280, 960)),
        (3000, 4000, (960, 1280)),
        (800, 600, (800, 600)),  # nhỏ hơn giới hạn: giữ nguyên, không phóng to
        (1280, 720, (1280, 720)),  # đúng bằng giới hạn: giữ nguyên
    ],
)
def test_target_size_giong_tinhKichThuocMoi_o_frontend(w: int, h: int, expected: tuple[int, int]) -> None:
    assert target_size(w, h) == expected


def test_normalize_tra_jpeg_rgb_da_thu_nho_va_khong_co_exif() -> None:
    out = normalize_like_app(_png(2000, 1000))

    assert out[:3] == b"\xff\xd8\xff"  # JPEG, bất kể đầu vào là PNG có alpha
    img = Image.open(io.BytesIO(out))
    assert img.format == "JPEG"
    assert img.mode == "RGB"
    assert img.size == (1280, 640)
    assert len(img.getexif()) == 0


def test_anh_png_va_jpeg_deu_ra_cung_mot_dinh_dang() -> None:
    buf = io.BytesIO()
    Image.new("RGB", (640, 480), (200, 10, 10)).save(buf, "JPEG", quality=95)

    for raw in (_png(640, 480, "RGB"), buf.getvalue()):
        assert Image.open(io.BytesIO(normalize_like_app(raw))).format == "JPEG"


def test_decode_normalized_tra_anh_rgb() -> None:
    img = decode_normalized(_png(300, 200))
    assert img.mode == "RGB"
    assert img.size == (300, 200)


def test_tu_choi_du_lieu_khong_phai_anh() -> None:
    with pytest.raises(ImageRejected):
        normalize_like_app(b"<html>khong phai anh</html>")


def test_tu_choi_anh_qua_nhieu_diem_anh(monkeypatch: pytest.MonkeyPatch) -> None:
    # Chặn "bom giải nén": ảnh nhỏ trên đĩa nhưng hàng trăm triệu điểm ảnh khi mở ra.
    monkeypatch.setattr(preprocess, "MAX_INPUT_PIXELS", 5_000)
    with pytest.raises(ImageRejected):
        normalize_like_app(_png(100, 100))


def test_jpeg_history_nen_lai_thanh_jpeg_va_chat_luong_thap_thi_nho_hon() -> None:
    from ai_detector.preprocess import jpeg_history

    rng = np.random.default_rng(0)
    noisy = Image.fromarray(rng.integers(0, 255, (120, 160, 3), dtype="uint8"))
    buf = io.BytesIO()
    noisy.save(buf, "PNG")
    png = buf.getvalue()

    low, high = jpeg_history(png, 60), jpeg_history(png, 98)

    assert low[:3] == high[:3] == b"\xff\xd8\xff"
    assert Image.open(io.BytesIO(low)).size == (160, 120)
    assert len(low) < len(high)


def test_quality_for_on_dinh_theo_ma_bam_va_nam_trong_khoang() -> None:
    from ai_detector.preprocess import quality_for

    q = quality_for("ab" * 32)

    assert q == quality_for("ab" * 32)  # cùng ảnh luôn cùng chất lượng → kết quả tái lập được
    assert 60 <= q <= 98
    assert len({quality_for(f"{i:064x}") for i in range(200)}) > 20  # phân bố đủ rộng
