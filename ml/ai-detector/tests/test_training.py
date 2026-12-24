"""Huấn luyện + đánh giá. Dữ liệu ở đây là dữ liệu TỔNG HỢP chỉ để kiểm tra mã chạy đúng logic —
con số trong test KHÔNG phải độ chính xác của mô hình thật."""

import numpy as np
import pytest

from ai_detector import training


def _synthetic(n_per_group: int = 80, d: int = 16, seed: int = 0):
    """2 nguồn ảnh thật + 3 bộ sinh ảnh AI; lớp AI lệch nhẹ theo một hướng cố định."""
    rng = np.random.default_rng(seed)
    direction = rng.normal(size=d)
    direction /= np.linalg.norm(direction)
    xs, ys, groups = [], [], []
    for name in ("real:cam_a", "real:cam_b"):
        xs.append(rng.normal(size=(n_per_group, d)))
        ys += [0] * n_per_group
        groups += [name] * n_per_group
    for name in ("fake:gen_x", "fake:gen_y", "fake:gen_z"):
        xs.append(rng.normal(size=(n_per_group, d)) + 2.5 * direction)
        ys += [1] * n_per_group
        groups += [name] * n_per_group
    x = np.vstack(xs).astype(np.float32)
    x /= np.linalg.norm(x, axis=1, keepdims=True)
    return x, np.array(ys), np.array(groups)


def test_threshold_at_fpr_giu_ti_le_bao_dong_nham_khong_vuot_muc_tieu() -> None:
    rng = np.random.default_rng(1)
    real_scores = rng.uniform(0, 1, size=2000)

    thr = training.threshold_at_fpr(real_scores, 0.05)

    assert (real_scores >= thr).mean() <= 0.05 + 1e-9
    assert (real_scores >= thr).mean() >= 0.04  # không đặt ngưỡng cao hơn mức cần thiết


def test_threshold_at_fpr_khong_co_anh_that_thi_bao_loi() -> None:
    with pytest.raises(ValueError):
        training.threshold_at_fpr(np.array([]), 0.05)


def test_giu_lai_bo_sinh_anh_do_dung_tung_bo_va_tra_diem_anh_that_de_chon_nguong() -> None:
    x, y, g = _synthetic()

    result = training.generator_holdout_eval(x, y, g, c=1.0, target_fpr=0.05, n_splits=3)

    folds = {f["held_out_fake"]: f for f in result["folds"]}
    assert set(folds) == {"fake:gen_x", "fake:gen_y", "fake:gen_z"}
    for f in folds.values():
        assert f["auc"] > 0.9  # dữ liệu tổng hợp tách được rõ
        assert 0.0 <= f["tpr_at_target_fpr"] <= 1.0
    # điểm ngoài-mẫu của MỌI ảnh thật phải được trả về để chọn ngưỡng triển khai
    assert result["oof_real_scores"].size == int((y == 0).sum())


def test_giu_lai_bo_sinh_anh_can_it_nhat_2_bo_sinh_anh() -> None:
    x, y, g = _synthetic()
    keep = np.isin(g, ["real:cam_a", "real:cam_b", "fake:gen_x"])

    with pytest.raises(ValueError, match="bộ sinh ảnh"):
        training.generator_holdout_eval(x[keep], y[keep], g[keep])


def test_giu_lai_mien_anh_that_do_ti_le_bao_dong_nham_o_nguon_chua_thay() -> None:
    x, y, g = _synthetic()
    rng = np.random.default_rng(5)
    # Một nguồn ảnh thật THỨ BA nằm ở vùng đặc trưng khác hẳn (như ảnh UAV so với ảnh đời thường):
    # lúc bị giữ lại, mô hình chưa từng thấy loại ảnh thật này.
    odd = rng.normal(size=(80, x.shape[1])).astype(np.float32) + 4.0
    odd /= np.linalg.norm(odd, axis=1, keepdims=True)
    x2 = np.vstack([x, odd])
    y2 = np.concatenate([y, np.zeros(80, dtype=int)])
    g2 = np.concatenate([g, np.array(["real:uav"] * 80)])

    out = training.real_domain_holdout_eval(x2, y2, g2, c=1.0, target_fpr=0.05)

    by_group = {r["held_out_real"]: r for r in out}
    assert set(by_group) == {"real:cam_a", "real:cam_b", "real:uav"}
    for r in out:
        assert 0.0 <= r["flagged_fraction"] <= 1.0
        assert r["n"] > 0
    assert by_group["real:cam_a"]["flagged_fraction"] < 0.2  # miền quen thuộc: ít báo động nhầm


def test_giu_lai_mien_anh_that_can_it_nhat_2_nguon_that() -> None:
    x, y, g = _synthetic()
    keep = g != "real:cam_b"

    with pytest.raises(ValueError, match="nguồn ảnh thật"):
        training.real_domain_holdout_eval(x[keep], y[keep], g[keep])


def test_fit_final_head_tra_dau_phan_loai_dung_chieu() -> None:
    x, y, g = _synthetic()

    head = training.fit_final_head(x, y, c=1.0, threshold=0.5, meta={"version": "t"})

    p = head.predict_proba(x)
    assert p[y == 1].mean() > p[y == 0].mean() + 0.5
    assert head.meta["version"] == "t"


def test_kiem_tra_loi_tat_kich_thuoc_phat_hien_tap_du_lieu_lech() -> None:
    rng = np.random.default_rng(2)
    n = 400
    y = np.repeat([0, 1], n // 2)
    groups = np.array([f"g{i % 8}" for i in range(n)])
    # Ảnh AI luôn 1024x1024, ảnh thật nhiều kích thước khác nhau → kích thước tự tố cáo nhãn.
    w = np.where(y == 1, 1024, rng.integers(400, 1280, size=n))
    h = np.where(y == 1, 1024, rng.integers(300, 1280, size=n))
    size_bytes = np.where(y == 1, 150_000, rng.integers(40_000, 400_000, size=n))

    auc = training.shortcut_audit(np.column_stack([w, h, size_bytes]), y, groups)

    assert auc > 0.9


def test_kiem_tra_loi_tat_khong_bao_dong_khi_kich_thuoc_khong_lien_quan_nhan() -> None:
    rng = np.random.default_rng(3)
    n = 400
    y = np.tile([0, 1], n // 2)
    groups = np.array([f"g{i % 8}" for i in range(n)])
    meta = np.column_stack(
        [rng.integers(400, 1280, n), rng.integers(300, 1280, n), rng.integers(40_000, 400_000, n)]
    )

    auc = training.shortcut_audit(meta, y, groups)

    assert 0.35 < auc < 0.65


def _with_orthogonal_new_generator(per: int = 80):
    """Thêm bộ sinh ảnh 'đời mới' nằm theo hướng VUÔNG GÓC với mọi bộ sinh cũ: mô hình chưa từng thấy
    nó thì không có cách nào nhận ra (AUC ≈ 0.5); nếu nó bị lọt vào tập huấn luyện thì sẽ nhận ra ngay (≈ 1)."""
    x, y, g = _synthetic()
    rng = np.random.default_rng(7)
    d = x.shape[1]
    old_dir = x[y == 1].mean(axis=0) - x[y == 0].mean(axis=0)
    new_dir = rng.normal(size=d)
    new_dir -= new_dir @ old_dir / (old_dir @ old_dir) * old_dir
    new_dir /= np.linalg.norm(new_dir)
    nx = (rng.normal(size=(per, d)) + 4.0 * new_dir).astype(np.float32)
    nx /= np.linalg.norm(nx, axis=1, keepdims=True)
    return (np.vstack([x, nx]), np.concatenate([y, np.ones(per, dtype=y.dtype)]),
            np.concatenate([g, np.array(["fake:gen_new"] * per)]))


def test_bo_sinh_anh_doi_moi_khong_duoc_lot_vao_huan_luyen() -> None:
    x, y, g = _with_orthogonal_new_generator()

    result = training.newer_generators_eval(x, y, g, new_groups=["fake:gen_new"], c=1.0, target_fpr=0.05, n_splits=3)

    (row,) = result["generators"]
    assert row["generator"] == "fake:gen_new"
    assert row["n"] == 80
    assert row["auc"] < 0.75  # chưa từng thấy hướng này thì không phân biệt được
    assert result["train_fake_groups"] == ["fake:gen_x", "fake:gen_y", "fake:gen_z"]
    assert result["mean_auc"] == pytest.approx(row["auc"])
    assert result["mean_tpr_at_target_fpr"] == pytest.approx(row["tpr_at_target_fpr"])


def test_bo_sinh_anh_doi_moi_bat_duoc_khi_cung_ho_voi_bo_cu() -> None:
    x, y, g = _synthetic()
    held = g == "fake:gen_z"

    result = training.newer_generators_eval(x, y, g, new_groups=["fake:gen_z"], n_splits=3)

    assert held.sum() > 0
    assert result["generators"][0]["auc"] > 0.9
    assert 0.0 <= result["generators"][0]["tpr_at_target_fpr"] <= 1.0


def test_bo_sinh_anh_doi_moi_bao_loi_khi_ten_la_hoac_het_bo_cu() -> None:
    x, y, g = _synthetic()
    with pytest.raises(ValueError, match="không có trong dữ liệu"):
        training.newer_generators_eval(x, y, g, new_groups=["fake:khong_ton_tai"])
    with pytest.raises(ValueError, match="bộ sinh ảnh cũ"):
        training.newer_generators_eval(x, y, g, new_groups=["fake:gen_x", "fake:gen_y", "fake:gen_z"])
    with pytest.raises(ValueError, match="không có trong dữ liệu"):
        training.newer_generators_eval(x, y, g, new_groups=["real:cam_a"])  # chỉ nhận nhóm ảnh AI


# ---- Đối chứng: thêm nhóm ảnh THẬT có làm mô hình bỏ lọt ảnh AI cùng chủ đề không? -----------------------------


def _synthetic_domain_data(seed: int = 0) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Ảnh thật 'cũ' và ảnh AI nằm ở hai cụm tách bạch; ảnh AI 'chủ đề thiên tai' nằm sát cụm ảnh thật
    'thiên tai', chỉ lệch nhẹ về phía ảnh AI — đúng tình huống mô hình có thể học "chủ đề thiên tai ⇒ thật"."""
    rng = np.random.default_rng(seed)
    dim = 8
    axis = np.eye(dim) * 3  # mỗi cụm một trục riêng

    def blob(center: np.ndarray, n: int) -> np.ndarray:
        return center + rng.normal(0, 0.5, size=(n, dim))

    parts = [
        (blob(axis[0], 300), 0, "real:old"),
        (blob(axis[1], 300), 1, "fake:other"),
        (blob(axis[2], 200), 0, "real:domain"),
        (blob(axis[2] + 0.2 * axis[1], 150), 1, "fake:probe"),
    ]
    x = np.concatenate([p[0] for p in parts]).astype(np.float32)
    x /= np.linalg.norm(x, axis=1, keepdims=True)
    y = np.concatenate([np.full(len(p[0]), p[1]) for p in parts])
    group = np.concatenate([np.full(len(p[0]), p[2]) for p in parts])
    return x, y, group


def test_real_group_ablation_cho_thay_nhom_that_cung_chu_de_lam_tut_recall() -> None:
    from ai_detector.training import real_group_ablation

    x, y, group = _synthetic_domain_data()
    result = real_group_ablation(x, y, group, probe_fake="fake:probe", extra_real=["real:domain"], seed=0)
    assert result["without"]["probe_recall"] > result["with"]["probe_recall"] + 0.2
    assert set(result["with"]["extra_false_alarm"]) == {"real:domain"}
    assert result["without"]["threshold"] > 0 and result["with"]["threshold"] > 0


def test_real_group_ablation_khong_dua_nhom_thu_vao_huan_luyen(monkeypatch: pytest.MonkeyPatch) -> None:
    """Nhóm AI dùng để thử KHÔNG được lọt vào huấn luyện, và 20% mỗi nguồn ảnh thật được để riêng làm kiểm chứng."""
    from ai_detector import training as training_module

    sizes: list[int] = []
    real_fit = training_module._fit

    def spy(x_train: np.ndarray, y_train: np.ndarray, c: float):  # noqa: ANN202
        sizes.append(len(y_train))
        return real_fit(x_train, y_train, c)

    monkeypatch.setattr(training_module, "_fit", spy)
    x, y, group = _synthetic_domain_data()
    training_module.real_group_ablation(x, y, group, probe_fake="fake:probe", extra_real=["real:domain"], seed=0)
    # không có extra: 240 thật cũ (300 − 60 kiểm chứng) + 300 AI khác = 540; có extra: + 160 (200 − 40) = 700.
    # Nếu 150 ảnh nhóm thử lọt vào huấn luyện thì số dòng sẽ là 690/850.
    assert sizes == [540, 700]


def test_real_group_ablation_bao_loi_khi_thieu_nhom() -> None:
    from ai_detector.training import real_group_ablation

    x, y, group = _synthetic_domain_data()
    with pytest.raises(ValueError, match="không có trong dữ liệu"):
        real_group_ablation(x, y, group, probe_fake="fake:khong_co", extra_real=["real:domain"])
    with pytest.raises(ValueError, match="không có trong dữ liệu"):
        real_group_ablation(x, y, group, probe_fake="fake:probe", extra_real=["real:khong_co"])
    with pytest.raises(ValueError, match="phải bắt đầu bằng"):
        real_group_ablation(x, y, group, probe_fake="real:old", extra_real=["real:domain"])


# ---- Đối chứng tổng quát: có nên thêm cặp "ảnh thật + bản AI cùng nội dung" không? ---------------------------


def _synthetic_aligned_data(seed: int = 0) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Như _synthetic_domain_data, thêm một CẶP cùng nội dung: ảnh thật `real:ctrl` nằm ở cụm thiên tai và bản AI
    `fake:aligned` của chính nó, chỉ lệch về hướng "dấu vết AI" (trục 1) — đúng thứ mô hình cần để không còn dựa
    vào chủ đề."""
    rng = np.random.default_rng(seed)
    dim = 8
    axis = np.eye(dim) * 3

    def blob(center: np.ndarray, n: int) -> np.ndarray:
        return center + rng.normal(0, 0.5, size=(n, dim))

    parts = [
        (blob(axis[0], 300), 0, "real:old"),
        (blob(axis[1], 300), 1, "fake:other"),
        (blob(axis[2], 200), 0, "real:domain"),
        (blob(axis[2] + 0.2 * axis[1], 150), 1, "fake:probe"),
        (blob(axis[2], 100), 0, "real:ctrl"),
        (blob(axis[2] + 0.2 * axis[1], 100), 1, "fake:aligned"),
    ]
    x = np.concatenate([p[0] for p in parts]).astype(np.float32)
    x /= np.linalg.norm(x, axis=1, keepdims=True)
    y = np.concatenate([np.full(len(p[0]), p[1]) for p in parts])
    group = np.concatenate([np.full(len(p[0]), p[2]) for p in parts])
    return x, y, group


def test_group_ablation_cap_cung_noi_dung_cuu_duoc_recall_bi_tut() -> None:
    from ai_detector.training import group_ablation

    x, y, group = _synthetic_aligned_data()
    result = group_ablation(
        x, y, group, probe_fake="fake:probe",
        configs={
            "base": [],
            "them_that": ["real:domain"],
            "them_that_va_cap": ["real:domain", "real:ctrl", "fake:aligned"],
        },
        seed=0,
    )
    base, them, cap = (result[k]["probe_recall"] for k in ("base", "them_that", "them_that_va_cap"))
    assert them < base - 0.2  # thêm ảnh thật cùng chủ đề làm tụt (lối tắt ngữ nghĩa)
    assert cap > them + 0.2  # thêm cả cặp cùng nội dung thì phục hồi


def test_group_ablation_bao_bao_dong_nham_cho_moi_nhom_that_o_moi_cau_hinh() -> None:
    from ai_detector.training import group_ablation

    x, y, group = _synthetic_aligned_data()
    result = group_ablation(
        x, y, group, probe_fake="fake:probe",
        configs={"base": [], "full": ["real:domain", "real:ctrl", "fake:aligned"]}, seed=0,
    )
    for cfg in ("base", "full"):
        assert set(result[cfg]["false_alarm"]) == {"real:domain", "real:ctrl"}  # nhóm AI không có "báo động nhầm"
        assert all(0.0 <= v <= 1.0 for v in result[cfg]["false_alarm"].values())


def test_group_ablation_chi_dung_dung_nhom_cua_tung_cau_hinh(monkeypatch: pytest.MonkeyPatch) -> None:
    from ai_detector import training as training_module

    sizes: list[int] = []
    real_fit = training_module._fit

    def spy(x_train: np.ndarray, y_train: np.ndarray, c: float):  # noqa: ANN202
        sizes.append(len(y_train))
        return real_fit(x_train, y_train, c)

    monkeypatch.setattr(training_module, "_fit", spy)
    x, y, group = _synthetic_aligned_data()
    training_module.group_ablation(
        x, y, group, probe_fake="fake:probe",
        configs={"base": [], "them_that": ["real:domain"], "day_du": ["real:domain", "real:ctrl", "fake:aligned"]},
        seed=0,
    )
    # base: 240 thật cũ + 300 AI khác = 540. +160 (domain: 200 − 40 kiểm chứng) = 700.
    # đầy đủ: + 80 (ctrl: 100 − 20) + 100 AI cùng nội dung = 880. Nhóm thử (150) không bao giờ vào.
    assert sizes == [540, 700, 880]


def test_group_ablation_bao_loi_dau_vao() -> None:
    from ai_detector.training import group_ablation

    x, y, group = _synthetic_aligned_data()
    with pytest.raises(ValueError, match="không có trong dữ liệu"):
        group_ablation(x, y, group, probe_fake="fake:khong_co", configs={"a": []})
    with pytest.raises(ValueError, match="không có trong dữ liệu"):
        group_ablation(x, y, group, probe_fake="fake:probe", configs={"a": ["real:khong_co"]})
    with pytest.raises(ValueError, match="phải bắt đầu bằng"):
        group_ablation(x, y, group, probe_fake="real:old", configs={"a": []})
    with pytest.raises(ValueError, match="cấu hình"):
        group_ablation(x, y, group, probe_fake="fake:probe", configs={})
    with pytest.raises(ValueError, match="nhóm thử"):
        group_ablation(x, y, group, probe_fake="fake:probe", configs={"a": ["fake:probe"]})
