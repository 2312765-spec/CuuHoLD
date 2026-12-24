"""Gộp hai tệp đặc trưng: chỉ hợp lệ khi cùng cấu hình CLIP, loại ảnh trùng, bỏ ảnh nhãn xung đột."""

import numpy as np
import pytest

from ai_detector.dataset import Features, merge_features


def _feats(shas: list[str], labels: list[int], groups: list[str], **overrides: object) -> Features:
    n = len(shas)
    base = {
        "x": np.arange(n * 4, dtype=np.float32).reshape(n, 4),
        "y": np.array(labels, dtype=np.int64),
        "group": np.array(groups),
        "sha": np.array(shas),
        "size_meta": np.ones((n, 3), dtype=np.int64),
        "backbone": "ViT-B-32",
        "pretrained": "openai",
        "crop_mode": "resize",
        "feature_set": "final",
        "fake_jpeg_prepass": True,
    }
    base.update(overrides)
    return Features(**base)  # type: ignore[arg-type]


def test_merge_noi_hai_tap_va_giu_cau_hinh() -> None:
    a = _feats(["a1", "a2"], [0, 1], ["real:coco", "fake:adm"], skipped=["x"])
    b = _feats(["b1"], [0], ["real:medic"], skipped=["y"])
    merged = merge_features(a, b)
    assert len(merged.y) == 3
    assert list(merged.group) == ["real:coco", "fake:adm", "real:medic"]
    assert merged.x.shape == (3, 4)
    assert merged.skipped == ["x", "y"]
    assert (merged.backbone, merged.pretrained, merged.feature_set, merged.fake_jpeg_prepass) == (
        "ViT-B-32", "openai", "final", True,
    )


def test_merge_bo_anh_trung_giu_ban_dau_tien() -> None:
    a = _feats(["s1", "s2"], [0, 0], ["real:coco", "real:coco"])
    b = _feats(["s2", "s3"], [0, 0], ["real:medic", "real:medic"])
    merged = merge_features(a, b)
    assert list(merged.sha) == ["s1", "s2", "s3"]
    assert list(merged.group) == ["real:coco", "real:coco", "real:medic"]  # s2 giữ ở nguồn đầu


def test_merge_bo_ca_hai_khi_cung_anh_nhung_khac_nhan() -> None:
    a = _feats(["s1", "s2"], [0, 0], ["real:coco", "real:coco"])
    b = _feats(["s2"], [1], ["fake:adm"])
    merged = merge_features(a, b)
    assert list(merged.sha) == ["s1"]  # không biết s2 thật hay giả → bỏ, giống scan_dataset


@pytest.mark.parametrize(
    ("field", "value"),
    [("backbone", "ViT-L-14"), ("pretrained", "laion2b"), ("crop_mode", "native"),
     ("feature_set", "multilayer"), ("fake_jpeg_prepass", False)],
)
def test_merge_tu_choi_khi_cau_hinh_lech(field: str, value: object) -> None:
    a = _feats(["a1"], [0], ["real:coco"])
    b = _feats(["b1"], [0], ["real:medic"], **{field: value})
    with pytest.raises(ValueError, match=field):
        merge_features(a, b)


def test_merge_tu_choi_khi_so_chieu_dac_trung_khac_nhau() -> None:
    a = _feats(["a1"], [0], ["real:coco"])
    b = _feats(["b1"], [0], ["real:medic"], x=np.zeros((1, 9), dtype=np.float32))
    with pytest.raises(ValueError, match="chiều"):
        merge_features(a, b)
