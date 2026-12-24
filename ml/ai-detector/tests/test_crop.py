"""Chế độ cắt "gốc": lấy vùng 224x224 ở giữa theo điểm ảnh gốc, KHÔNG thu nhỏ. Thu nhỏ về 224 làm ảnh AI
độ phân giải thấp (128/256 px) bị phóng to và nhoè — tín hiệu "độ phân giải" đó là lối tắt, không phải
dấu vết của ảnh AI."""

import numpy as np
import pytest
from PIL import Image

from ai_detector.features import native_center_crop


def test_cat_dung_vung_giua_theo_diem_anh_goc() -> None:
    arr = np.zeros((600, 800, 3), dtype=np.uint8)
    arr[300 - 112 : 300 + 112, 400 - 112 : 400 + 112] = (255, 0, 0)  # đúng vùng giữa 224x224

    out = native_center_crop(Image.fromarray(arr), 224)

    assert out.size == (224, 224)
    assert np.asarray(out).min(axis=(0, 1)).tolist() == [255, 0, 0]  # toàn bộ vùng cắt là màu đỏ: không bị co/giãn


def test_anh_nho_hon_kich_thuoc_cat_thi_phong_to_den_vua_roi_cat() -> None:
    out = native_center_crop(Image.new("RGB", (128, 128), (10, 20, 30)), 224)
    assert out.size == (224, 224)


def test_anh_chu_nhat_nho_phong_theo_canh_ngan() -> None:
    out = native_center_crop(Image.new("RGB", (200, 100), (1, 2, 3)), 224)
    assert out.size == (224, 224)


@pytest.mark.parametrize("size", [(224, 224), (500, 375), (1280, 720)])
def test_luon_tra_anh_rgb_dung_kich_thuoc(size: tuple[int, int]) -> None:
    out = native_center_crop(Image.new("L", size, 128), 224)
    assert out.mode == "RGB" and out.size == (224, 224)


def test_ghep_dac_trung_nhieu_tang_chuan_hoa_tung_tang_va_tong_the_la_vector_don_vi() -> None:
    from ai_detector.features import combine_layer_features

    rng = np.random.default_rng(0)
    # Hai tầng có độ lớn rất khác nhau: nếu không chuẩn hoá riêng, tầng lớn sẽ lấn át tầng nhỏ.
    layers = [rng.normal(size=(5, 4)) * 100.0, rng.normal(size=(5, 6)) * 0.01]

    out = combine_layer_features(layers)

    assert out.shape == (5, 10)
    np.testing.assert_allclose(np.linalg.norm(out, axis=1), 1.0, rtol=1e-5)
    # mỗi tầng đóng góp đúng 1/k bình phương độ dài
    np.testing.assert_allclose(np.linalg.norm(out[:, :4], axis=1) ** 2, 0.5, rtol=1e-5)
    np.testing.assert_allclose(np.linalg.norm(out[:, 4:], axis=1) ** 2, 0.5, rtol=1e-5)


def test_embedder_tu_choi_feature_set_la() -> None:
    from ai_detector.features import ClipEmbedder

    with pytest.raises(ValueError, match="feature_set"):
        ClipEmbedder(feature_set="khong-ton-tai")
