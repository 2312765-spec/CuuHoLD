"""Trọng số CLIP của OpenAI chỉ đúng với hàm kích hoạt QuickGELU. open_clip KHÔNG báo lỗi khi ghép nhầm (chỉ cảnh báo),
và mô hình bản 2026-12-20 đã bị huấn luyện trên đặc trưng sai vì vậy."""

import inspect

import pytest

from ai_detector.features import ClipEmbedder, check_backbone


def test_mac_dinh_dung_quickgelu():
    assert inspect.signature(ClipEmbedder).parameters["model_name"].default == "ViT-B-32-quickgelu"


def test_ghep_nham_ham_kich_hoat_thi_bao_loi():
    with pytest.raises(ValueError, match="quickgelu"):
        check_backbone("ViT-B-32", "openai")


def test_ghep_dung_thi_qua():
    check_backbone("ViT-B-32-quickgelu", "openai")
    check_backbone("ViT-B-32", "laion2b_s34b_b79k")
