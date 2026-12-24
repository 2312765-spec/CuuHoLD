"""Quét thư mục dữ liệu + trích đặc trưng. Dùng ảnh tổng hợp và bộ trích đặc trưng giả — chỉ kiểm
tra logic (chống trùng, nhãn xung đột, ảnh hỏng, đúng định dạng đầu ra), không đo chất lượng mô hình."""

import io
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from ai_detector.dataset import extract_features, load_features, save_features, scan_dataset


def _write_image(path: Path, color: tuple[int, int, int], size: tuple[int, int] = (64, 48), fmt: str = "PNG") -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", size, color).save(path, fmt)


class FakeEmbedder:
    dim = 4

    def embed(self, images: list[Image.Image]) -> np.ndarray:
        rows = [[float(np.asarray(im).mean()) + 1.0, 1.0, 2.0, 3.0] for im in images]
        v = np.array(rows, dtype=np.float32)
        return v / np.linalg.norm(v, axis=1, keepdims=True)


def test_scan_gan_nhan_va_nhom_theo_thu_muc(tmp_path: Path) -> None:
    _write_image(tmp_path / "real/cam_a/1.png", (10, 20, 30))
    _write_image(tmp_path / "real/cam_a/2.png", (11, 20, 30))
    _write_image(tmp_path / "fake/gen_x/1.png", (200, 20, 30))
    (tmp_path / "ghi_chu.txt").write_text("không phải ảnh")

    samples = scan_dataset(tmp_path)

    assert {(s.label, s.group) for s in samples} == {(0, "real:cam_a"), (1, "fake:gen_x")}
    assert len(samples) == 3


def test_scan_bo_anh_trung_noi_dung_trong_cung_nhan(tmp_path: Path) -> None:
    _write_image(tmp_path / "real/a/1.png", (5, 5, 5))
    _write_image(tmp_path / "real/b/copy.png", (5, 5, 5))  # cùng nội dung ở nguồn khác

    assert len(scan_dataset(tmp_path)) == 1


def test_scan_bo_ca_hai_neu_cung_mot_anh_mang_hai_nhan_trai_nguoc(tmp_path: Path) -> None:
    _write_image(tmp_path / "real/a/1.png", (9, 9, 9))
    _write_image(tmp_path / "fake/g/1.png", (9, 9, 9))  # nhãn nhiễu: không biết là thật hay giả
    _write_image(tmp_path / "real/a/2.png", (1, 2, 3))

    samples = scan_dataset(tmp_path)

    assert [s.label for s in samples] == [0]
    assert len(samples) == 1


def test_scan_gioi_han_so_anh_moi_nhom_va_tai_lap_duoc(tmp_path: Path) -> None:
    for i in range(10):
        _write_image(tmp_path / f"real/a/{i}.png", (i * 10, 0, 0))

    first = scan_dataset(tmp_path, max_per_group=4, seed=7)
    again = scan_dataset(tmp_path, max_per_group=4, seed=7)

    assert len(first) == 4
    assert [s.sha256 for s in first] == [s.sha256 for s in again]


def test_scan_khong_theo_lien_ket_tuong_trung(tmp_path: Path) -> None:
    _write_image(tmp_path / "real/a/1.png", (1, 1, 1))
    outside = tmp_path.parent / "ngoai_tap_du_lieu.png"
    _write_image(outside, (2, 2, 2))
    (tmp_path / "real/a/link.png").symlink_to(outside)

    assert len(scan_dataset(tmp_path)) == 1


def test_extract_ra_dung_hinh_dang_va_ghi_kich_thuoc_sau_chuan_hoa(tmp_path: Path) -> None:
    _write_image(tmp_path / "real/a/big.png", (10, 10, 10), size=(2560, 1280))
    _write_image(tmp_path / "fake/g/small.png", (240, 10, 10), size=(100, 50))

    feats = extract_features(scan_dataset(tmp_path), FakeEmbedder(), batch_size=1)

    assert feats.x.shape == (2, 4)
    assert set(feats.y.tolist()) == {0, 1}
    by_group = {g: m for g, m in zip(feats.group, feats.size_meta, strict=True)}
    assert tuple(by_group["real:a"][:2]) == (1280, 640)  # đã thu nhỏ như app
    assert tuple(by_group["fake:g"][:2]) == (100, 50)  # ảnh nhỏ giữ nguyên
    assert feats.skipped == []


def test_extract_bo_qua_file_hong_va_ghi_lai_thay_vi_lam_hong_ca_lo(tmp_path: Path) -> None:
    _write_image(tmp_path / "real/a/ok.png", (10, 10, 10))
    (tmp_path / "real/a").mkdir(parents=True, exist_ok=True)
    (tmp_path / "real/a/hong.jpg").write_bytes(b"\xff\xd8\xff du lieu bi cut")

    feats = extract_features(scan_dataset(tmp_path), FakeEmbedder())

    assert feats.x.shape[0] == 1
    assert len(feats.skipped) == 1
    assert feats.skipped[0].endswith("hong.jpg")


def test_luu_va_nap_features_khong_dung_pickle(tmp_path: Path) -> None:
    _write_image(tmp_path / "real/a/1.png", (10, 10, 10))
    _write_image(tmp_path / "fake/g/1.png", (200, 10, 10))
    feats = extract_features(scan_dataset(tmp_path), FakeEmbedder())

    save_features(feats, tmp_path / "f.npz")
    loaded = load_features(tmp_path / "f.npz")

    np.testing.assert_allclose(loaded.x, feats.x)
    assert loaded.group.tolist() == feats.group.tolist()
    with np.load(tmp_path / "f.npz", allow_pickle=False) as data:  # phải nạp được khi cấm pickle
        assert data["group"].dtype.kind == "U"


def test_extract_anh_rong_tra_mang_rong(tmp_path: Path) -> None:
    feats = extract_features([], FakeEmbedder())
    assert feats.x.shape == (0, 4)


@pytest.mark.parametrize("name", ["x.JPG", "x.jpeg", "x.webp"])
def test_scan_nhan_cac_duoi_anh_pho_bien(tmp_path: Path, name: str) -> None:
    fmt = {"JPG": "JPEG", "jpeg": "JPEG", "webp": "WEBP"}[name.rsplit(".", 1)[1]]
    buf = io.BytesIO()
    Image.new("RGB", (32, 32), (7, 7, 7)).save(buf, fmt)
    p = tmp_path / "real/a" / name
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(buf.getvalue())

    assert len(scan_dataset(tmp_path)) == 1


def test_features_ghi_nho_backbone_da_dung_de_trich_dac_trung(tmp_path: Path) -> None:
    _write_image(tmp_path / "real/a/1.png", (10, 10, 10))
    feats = extract_features(
        scan_dataset(tmp_path), FakeEmbedder(), backbone="ViT-B-32", pretrained="openai"
    )

    save_features(feats, tmp_path / "f.npz")
    loaded = load_features(tmp_path / "f.npz")

    assert (loaded.backbone, loaded.pretrained) == ("ViT-B-32", "openai")


def test_save_image_bytes_giu_nguyen_byte_goc_va_dat_ten_theo_noi_dung(tmp_path: Path) -> None:
    from ai_detector.dataset import save_image_bytes

    buf = io.BytesIO()
    Image.new("RGB", (40, 30), (9, 8, 7)).save(buf, "PNG")
    raw = buf.getvalue()

    path = save_image_bytes(raw, tmp_path / "out")

    assert path is not None and path.suffix == ".png"
    assert path.read_bytes() == raw  # không nén lại: dấu vết gốc của ảnh được giữ
    assert save_image_bytes(raw, tmp_path / "out") == path  # cùng nội dung → cùng tên, không nhân đôi
    assert len(list((tmp_path / "out").iterdir())) == 1


def test_save_image_bytes_bo_qua_du_lieu_khong_phai_anh(tmp_path: Path) -> None:
    from ai_detector.dataset import save_image_bytes

    assert save_image_bytes(b"day khong phai anh", tmp_path / "out") is None
    assert not (tmp_path / "out").exists() or not list((tmp_path / "out").iterdir())


def test_features_ghi_nho_che_do_cat(tmp_path: Path) -> None:
    _write_image(tmp_path / "real/a/1.png", (10, 10, 10))
    feats = extract_features(scan_dataset(tmp_path), FakeEmbedder(), backbone="ViT-B-32", pretrained="openai",
                             crop_mode="native")

    save_features(feats, tmp_path / "f.npz")

    assert load_features(tmp_path / "f.npz").crop_mode == "native"


def test_features_ghi_nho_bo_dac_trung(tmp_path: Path) -> None:
    _write_image(tmp_path / "real/a/1.png", (10, 10, 10))
    feats = extract_features(scan_dataset(tmp_path), FakeEmbedder(), backbone="ViT-B-32", pretrained="openai",
                             feature_set="multilayer")

    save_features(feats, tmp_path / "f.npz")

    assert load_features(tmp_path / "f.npz").feature_set == "multilayer"
    # file cũ không có trường này vẫn nạp được, mặc định là tầng cuối
    with np.load(tmp_path / "f.npz", allow_pickle=False) as data:
        legacy = {k: data[k] for k in data.files if k != "feature_set"}
    np.savez(tmp_path / "old.npz", **legacy)
    assert load_features(tmp_path / "old.npz").feature_set == "final"


def test_nen_jpeg_truoc_cho_anh_ai_khong_dong_vao_anh_that(tmp_path: Path) -> None:
    # Ảnh thật vốn đã qua nén JPEG, ảnh AI là PNG chưa từng nén: sự khác biệt đó là lối tắt.
    # Nén JPEG ngẫu nhiên trước cho ảnh AI để hai lớp cùng có "lịch sử JPEG".
    rng = np.random.default_rng(0)
    for label in ("real/a", "fake/g"):
        arr = rng.integers(0, 255, (96, 96, 3), dtype=np.uint8)
        path = tmp_path / label / "1.png"
        path.parent.mkdir(parents=True, exist_ok=True)
        Image.fromarray(arr).save(path, "PNG")
    samples = scan_dataset(tmp_path)

    plain = extract_features(samples, FakeEmbedder())
    pre = extract_features(samples, FakeEmbedder(), fake_jpeg_prepass=True)

    plain_bytes = dict(zip(plain.group.tolist(), plain.size_meta[:, 2].tolist(), strict=True))
    pre_bytes = dict(zip(pre.group.tolist(), pre.size_meta[:, 2].tolist(), strict=True))
    assert pre_bytes["real:a"] == plain_bytes["real:a"]  # ảnh thật không bị đụng tới
    assert pre_bytes["fake:g"] != plain_bytes["fake:g"]
    assert pre.fake_jpeg_prepass is True and plain.fake_jpeg_prepass is False
    save_features(pre, tmp_path / "p.npz")
    assert load_features(tmp_path / "p.npz").fake_jpeg_prepass is True
