"""Quy trình huấn luyện đầu-cuối trên đặc trưng tổng hợp: kiểm tra đầu ra và các cảnh báo trung
thực. Con số trong test KHÔNG phải chất lượng mô hình thật."""

import json
from pathlib import Path

import numpy as np
import pytest

from ai_detector.dataset import Features, save_features
from ai_detector.head import load_head
from ai_detector.pipeline import train_from_features


def _features(path: Path, biased_size: bool = False) -> Path:
    rng = np.random.default_rng(0)
    d, per = 16, 60
    direction = rng.normal(size=d)
    direction /= np.linalg.norm(direction)
    xs, ys, gs = [], [], []
    for name in ("real:a", "real:b"):
        xs.append(rng.normal(size=(per, d)))
        ys += [0] * per
        gs += [name] * per
    for name in ("fake:x", "fake:y"):
        xs.append(rng.normal(size=(per, d)) + 2.5 * direction)
        ys += [1] * per
        gs += [name] * per
    x = np.vstack(xs).astype(np.float32)
    x /= np.linalg.norm(x, axis=1, keepdims=True)
    y = np.array(ys)
    n = len(y)
    if biased_size:
        meta = np.column_stack(
            [np.where(y == 1, 1024, rng.integers(400, 1280, n)), np.where(y == 1, 1024, rng.integers(300, 1280, n)),
             np.where(y == 1, 150_000, rng.integers(40_000, 400_000, n))]
        )
    else:
        meta = np.column_stack(
            [rng.integers(400, 1280, n), rng.integers(300, 1280, n), rng.integers(40_000, 400_000, n)]
        )
    feats = Features(x=x, y=y, group=np.array(gs), sha=np.array([f"{i:064x}" for i in range(n)]),
                     size_meta=meta.astype(np.int64), skipped=[])
    save_features(feats, path)
    return path


def test_train_ghi_mo_hinh_va_bao_cao(tmp_path: Path) -> None:
    feats = _features(tmp_path / "f.npz")

    report = train_from_features(
        feats, tmp_path / "model", c=1.0, target_fpr=0.05, backbone="ViT-B-32", pretrained="openai"
    )

    head = load_head(tmp_path / "model")
    assert head.dim == 16
    assert 0.0 < head.threshold <= 1.0
    assert head.meta["backbone"] == "ViT-B-32"
    assert head.meta["pretrained"] == "openai"
    assert head.meta["version"]

    saved = json.loads((tmp_path / "model" / "report.json").read_text(encoding="utf-8"))
    assert saved["generator_holdout"]["mean_auc"] > 0.9
    assert {f["held_out_fake"] for f in saved["generator_holdout"]["folds"]} == {"fake:x", "fake:y"}
    assert {r["held_out_real"] for r in saved["real_domain_holdout"]} == {"real:a", "real:b"}
    assert saved["worst_real_domain_flagged"] <= 1.0
    assert saved["data"]["n_real"] == 120 and saved["data"]["n_fake"] == 120
    assert report["shortcut_auc"] < 0.65
    # Dữ liệu tổng hợp sạch: không có cảnh báo lối tắt/tổng quát hoá, nhưng 120 ảnh/lớp là quá ít
    # nên PHẢI có cảnh báo "dữ liệu ít" — báo cáo không được tỏ ra chắc chắn hơn thực tế.
    assert not any("kích thước" in w or "tổng quát" in w for w in saved["warnings"])
    assert any("Dữ liệu ít" in w for w in saved["warnings"])


def test_bao_cao_canh_bao_khi_tap_du_lieu_lech_kich_thuoc(tmp_path: Path) -> None:
    feats = _features(tmp_path / "f.npz", biased_size=True)

    report = train_from_features(feats, tmp_path / "model", c=1.0, target_fpr=0.05,
                                 backbone="ViT-B-32", pretrained="openai")

    assert report["shortcut_auc"] > 0.7
    assert any("kích thước" in w for w in report["warnings"])


def test_khong_ghi_de_mo_hinh_cu_khi_du_lieu_khong_du(tmp_path: Path) -> None:
    feats = _features(tmp_path / "f.npz")
    data = np.load(feats, allow_pickle=False)
    keep = data["group"] != "fake:y"  # chỉ còn 1 bộ sinh ảnh → không đo được tổng quát hoá
    save_features(Features(x=data["x"][keep], y=data["y"][keep], group=data["group"][keep],
                           sha=data["sha"][keep], size_meta=data["size_meta"][keep], skipped=[]),
                  tmp_path / "g.npz")
    out = tmp_path / "model"
    out.mkdir()
    (out / "head.json").write_text("{}", encoding="utf-8")

    with pytest.raises(ValueError, match="bộ sinh ảnh"):
        train_from_features(tmp_path / "g.npz", out, c=1.0, target_fpr=0.05,
                            backbone="ViT-B-32", pretrained="openai")

    assert (out / "head.json").read_text(encoding="utf-8") == "{}"  # mô hình cũ còn nguyên


def test_ke_thua_backbone_tu_file_dac_trung_va_chan_khi_khong_khop(tmp_path: Path) -> None:
    from dataclasses import replace

    from ai_detector.dataset import load_features

    base = load_features(_features(tmp_path / "f.npz"))
    save_features(replace(base, backbone="ViT-B-32", pretrained="openai"), tmp_path / "h.npz")

    train_from_features(tmp_path / "h.npz", tmp_path / "m1", c=1.0, target_fpr=0.05)
    assert load_head(tmp_path / "m1").meta["backbone"] == "ViT-B-32"
    assert load_head(tmp_path / "m1").meta["pretrained"] == "openai"

    # Ghi tên backbone khác với backbone đã dùng để trích đặc trưng → dịch vụ sẽ nạp sai mô hình
    # nhưng vẫn chạy bình thường và cho điểm vô nghĩa. Phải chặn từ lúc huấn luyện.
    with pytest.raises(ValueError, match="không khớp"):
        train_from_features(tmp_path / "h.npz", tmp_path / "m2", c=1.0, target_fpr=0.05, backbone="ViT-L-14")


def test_thieu_thong_tin_backbone_o_ca_hai_noi_thi_bao_loi(tmp_path: Path) -> None:
    feats = _features(tmp_path / "f.npz")  # file không ghi backbone
    with pytest.raises(ValueError, match="backbone"):
        train_from_features(feats, tmp_path / "m", c=1.0, target_fpr=0.05)


def test_bao_cao_co_phep_do_bo_sinh_anh_doi_moi_va_tu_them_tien_to_fake(tmp_path: Path) -> None:
    from ai_detector.pipeline import summarize

    feats = _features(tmp_path / "f.npz")

    report = train_from_features(feats, tmp_path / "model", c=1.0, target_fpr=0.05,
                                 backbone="ViT-B-32", pretrained="openai", new_generators=["y"])

    newer = report["new_generator_holdout"]
    assert [r["generator"] for r in newer["generators"]] == ["fake:y"]  # "y" tự thành "fake:y"
    assert newer["train_fake_groups"] == ["fake:x"]
    saved = json.loads((tmp_path / "model" / "report.json").read_text(encoding="utf-8"))
    assert saved["new_generator_holdout"]["mean_auc"] == pytest.approx(newer["mean_auc"])
    text = summarize(report)
    assert "(C)" in text and "fake:y" in text


def test_khong_khai_bao_bo_sinh_doi_moi_thi_khong_co_muc_do_do_(tmp_path: Path) -> None:
    from ai_detector.pipeline import summarize

    report = train_from_features(_features(tmp_path / "f.npz"), tmp_path / "model", c=1.0, target_fpr=0.05,
                                 backbone="ViT-B-32", pretrained="openai")

    assert "new_generator_holdout" not in report
    assert "(C)" not in summarize(report)


def test_canh_bao_khi_bat_duoc_it_anh_cua_bo_sinh_doi_moi(tmp_path: Path) -> None:
    # bộ sinh "đời mới" nằm vuông góc với bộ cũ: mô hình không có cách nào bắt được
    rng = np.random.default_rng(3)
    d, per = 16, 60
    xs, ys, gs = [], [], []
    for name in ("real:a", "real:b"):
        xs.append(rng.normal(size=(per, d)))
        ys += [0] * per
        gs += [name] * per
    for name, axis in (("fake:old1", 0), ("fake:old2", 0), ("fake:new", 1)):
        shift = np.zeros(d)
        shift[axis] = 4.0
        xs.append(rng.normal(size=(per, d)) + shift)
        ys += [1] * per
        gs += [name] * per
    x = np.vstack(xs).astype(np.float32)
    x /= np.linalg.norm(x, axis=1, keepdims=True)
    n = len(ys)
    save_features(Features(x=x, y=np.array(ys), group=np.array(gs), sha=np.array([f"{i:064x}" for i in range(n)]),
                           size_meta=rng.integers(300, 1280, (n, 3)).astype(np.int64), skipped=[]),
                  tmp_path / "f.npz")

    report = train_from_features(tmp_path / "f.npz", tmp_path / "model", c=1.0, target_fpr=0.05,
                                 backbone="ViT-B-32", pretrained="openai", new_generators=["fake:new"])

    assert report["new_generator_holdout"]["mean_tpr_at_target_fpr"] < 0.5
    assert any("đời mới" in w for w in report["warnings"])


def test_ten_bo_sinh_doi_moi_la_thi_bao_loi_va_khong_ghi_de_mo_hinh_cu(tmp_path: Path) -> None:
    out = tmp_path / "model"
    out.mkdir()
    (out / "head.json").write_text("{}", encoding="utf-8")

    with pytest.raises(ValueError, match="không có trong dữ liệu"):
        train_from_features(_features(tmp_path / "f.npz"), out, c=1.0, target_fpr=0.05,
                            backbone="ViT-B-32", pretrained="openai", new_generators=["khong_co"])

    assert (out / "head.json").read_text(encoding="utf-8") == "{}"
