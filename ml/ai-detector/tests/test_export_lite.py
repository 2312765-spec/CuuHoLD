"""Xuất đầu phân loại sang JSON cho bản Node (lite/)."""

import base64
import json

import numpy as np
import pytest

from ai_detector.head import LinearHead, save_head
from scripts.export_lite import export_lite


def _head(backbone: str = "ViT-B-32-quickgelu", **meta: object) -> LinearHead:
    return LinearHead(
        weights=np.linspace(-1, 1, 512, dtype=np.float32),
        bias=0.25,
        threshold=0.6,
        meta={"backbone": backbone, "pretrained": "openai", "feature_set": "final", "crop_mode": "resize",
              "version": "v", **meta},
    )


def test_xuat_giu_nguyen_trong_so(tmp_path):
    save_head(_head(), tmp_path / "m")
    export_lite(tmp_path / "m", tmp_path / "head.json")
    data = json.loads((tmp_path / "head.json").read_text(encoding="utf-8"))
    assert np.array_equal(np.frombuffer(base64.b64decode(data["weights"]), dtype="<f4"), _head().weights)
    assert (data["bias"], data["threshold"], data["meta"]["version"]) == (0.25, 0.6, "v")


@pytest.mark.parametrize("sai", [{"feature_set": "multilayer"}, {"crop_mode": "native"}, {"pretrained": "khac"}])
def test_mo_hinh_ban_node_khong_chay_duoc_thi_tu_choi(tmp_path, sai):
    save_head(_head(**sai), tmp_path / "m")
    with pytest.raises(ValueError, match="bản Node"):
        export_lite(tmp_path / "m", tmp_path / "head.json")


def test_mo_hinh_hoc_tren_dac_trung_gelu_sai_thi_tu_choi(tmp_path):
    save_head(_head(backbone="ViT-B-32"), tmp_path / "m")
    with pytest.raises(ValueError, match="bản Node"):
        export_lite(tmp_path / "m", tmp_path / "head.json")
