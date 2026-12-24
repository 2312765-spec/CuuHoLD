"""Đầu phân loại tuyến tính lưu bằng .npz + .json, KHÔNG dùng pickle: file mô hình do người khác
gửi tới không được phép chạy mã khi nạp."""

import json
from pathlib import Path

import numpy as np
import pytest

from ai_detector.head import LinearHead, load_head, save_head


def _head() -> LinearHead:
    return LinearHead(
        weights=np.array([1.5, -2.0, 0.5], dtype=np.float32),
        bias=-0.25,
        threshold=0.62,
        meta={"backbone": "ViT-B-32", "version": "test-1"},
    )


def test_predict_proba_nam_trong_0_1_va_dung_cong_thuc_sigmoid() -> None:
    head = _head()
    x = np.array([[0.2, 0.1, 0.9], [-1.0, 3.0, 0.0]], dtype=np.float32)

    p = head.predict_proba(x)

    assert p.shape == (2,)
    assert np.all((p >= 0) & (p <= 1))
    expected = 1 / (1 + np.exp(-(x @ head.weights + head.bias)))
    np.testing.assert_allclose(p, expected, rtol=1e-5)


def test_sai_so_chieu_thi_bao_loi_ro_rang() -> None:
    with pytest.raises(ValueError, match="chiều"):
        _head().predict_proba(np.zeros((1, 5), dtype=np.float32))


def test_luu_roi_nap_lai_giong_het(tmp_path: Path) -> None:
    save_head(_head(), tmp_path)
    loaded = load_head(tmp_path)

    np.testing.assert_array_equal(loaded.weights, _head().weights)
    assert loaded.bias == pytest.approx(-0.25)
    assert loaded.threshold == pytest.approx(0.62)
    assert loaded.meta["version"] == "test-1"


def test_khong_nap_file_npz_chua_doi_tuong_pickle(tmp_path: Path) -> None:
    np.savez(tmp_path / "head.npz", weights=np.array([object()], dtype=object), bias=np.float32(0))
    (tmp_path / "head.json").write_text(json.dumps({"threshold": 0.5, "meta": {}}), encoding="utf-8")

    with pytest.raises(ValueError):
        load_head(tmp_path)


def test_thieu_file_thi_bao_loi(tmp_path: Path) -> None:
    with pytest.raises(FileNotFoundError):
        load_head(tmp_path)
