"""Huấn luyện + đánh giá đầu phân loại.

Nguyên tắc đánh giá (điều làm số liệu đáng tin hay không):
  * KHÔNG chia ngẫu nhiên từng ảnh — ảnh cùng nguồn/cùng bộ sinh ảnh rất giống nhau nên số liệu bị
    thổi phồng. Hai câu hỏi được đo RIÊNG, mỗi câu bỏ hẳn một nhóm khỏi huấn luyện:
      (A) gặp bộ sinh ảnh AI chưa từng thấy thì phát hiện được bao nhiêu;
      (B) gặp nguồn ảnh THẬT chưa từng thấy thì báo động nhầm bao nhiêu.
  * Ngưỡng cảnh báo chọn theo tỉ lệ báo động nhầm trên ảnh thật (FPR) — với báo cáo cứu hộ, gắn cờ
    oan ảnh thật của người dân tốn kém hơn bỏ sót một ảnh AI (quản trị viên vẫn xem ảnh và duyệt tay).
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import GroupKFold, StratifiedKFold

from ai_detector.head import LinearHead


def threshold_at_fpr(real_scores: np.ndarray, target_fpr: float) -> float:
    """Ngưỡng nhỏ nhất sao cho tỉ lệ ảnh THẬT bị gắn cờ ≤ target_fpr."""
    scores = np.asarray(real_scores, dtype=np.float64)
    if scores.size == 0:
        raise ValueError("không có điểm của ảnh thật để chọn ngưỡng")
    if not 0.0 < target_fpr < 1.0:
        raise ValueError("target_fpr phải nằm trong (0, 1)")
    ordered = np.sort(scores)
    allowed = int(np.floor(target_fpr * scores.size))  # số ảnh thật được phép vượt ngưỡng
    if allowed == 0:
        return float(np.nextafter(ordered[-1], np.inf))
    return float(np.nextafter(ordered[-allowed - 1], np.inf))


def _fit(x: np.ndarray, y: np.ndarray, c: float) -> LogisticRegression:
    # scikit-learn ≥ 1.10: `alpha` = 1/C (tham số C sắp bị gỡ ở 1.14).
    clf = LogisticRegression(alpha=1.0 / c, max_iter=3000, class_weight="balanced")
    return clf.fit(x, y)


def group_ablation(
    x: np.ndarray,
    y: np.ndarray,
    group: np.ndarray,
    probe_fake: str,
    configs: Mapping[str, Sequence[str]],
    c: float = 1.0,
    target_fpr: float = 0.05,
    val_fraction: float = 0.2,
    seed: int = 0,
) -> dict[str, dict]:
    """Thêm một số nhóm (ảnh thật HOẶC ảnh AI) vào huấn luyện thì mô hình bắt ảnh AI cùng chủ đề tốt lên hay tệ đi?

    `configs` = {tên cấu hình: các nhóm được thêm}. Mọi nhóm KHÔNG nằm trong bất kỳ cấu hình nào luôn được huấn
    luyện (nền chung); các nhóm được nhắc tới chỉ vào huấn luyện ở cấu hình liệt kê chúng. Nhóm AI `probe_fake`
    KHÔNG bao giờ vào huấn luyện. Mỗi nguồn ảnh thật để riêng `val_fraction` ảnh làm tập kiểm chứng.
    Ngưỡng chọn ở `target_fpr` trên phần kiểm chứng của các nguồn ảnh thật nền (không thuộc nhóm nào được thêm),
    nên các cấu hình dùng chung một ngưỡng-đo và so sánh được với nhau.
    Trả về {cấu hình: {threshold, probe_recall, false_alarm{nhóm thật được thêm: tỉ lệ}}} — tỉ lệ báo động nhầm
    được đo cho MỌI nhóm thật được thêm ở MỌI cấu hình (kể cả cấu hình không dùng nhóm đó), để thấy tác động."""
    if not configs:
        raise ValueError("cần ít nhất một cấu hình để so sánh")
    if not probe_fake.startswith("fake:"):
        raise ValueError(f"probe_fake phải bắt đầu bằng 'fake:', nhận {probe_fake!r}")
    all_extras = sorted({name for extras in configs.values() for name in extras})
    present = set(group.tolist())
    for name in [probe_fake, *all_extras]:
        if name not in present:
            raise ValueError(f"nhóm {name!r} không có trong dữ liệu")
    if probe_fake in all_extras:
        raise ValueError("nhóm thử không được nằm trong nhóm thêm vào huấn luyện")

    rng = np.random.default_rng(seed)
    is_val = np.zeros(len(y), dtype=bool)
    for name in sorted(present):
        if name.startswith("real:"):
            idx = np.flatnonzero(group == name)
            is_val[rng.choice(idx, size=max(1, int(len(idx) * val_fraction)), replace=False)] = True

    is_extra = np.isin(group, all_extras)
    is_probe = group == probe_fake
    base_real_val = (y == 0) & ~is_extra & is_val
    real_extras = [name for name in all_extras if name.startswith("real:")]
    result: dict[str, dict] = {}
    for label, extras in configs.items():
        used = np.isin(group, list(extras))
        train = ~is_probe & ~is_val & (~is_extra | used)
        scores = _fit(x[train], y[train], c).predict_proba(x)[:, 1]
        threshold = threshold_at_fpr(scores[base_real_val], target_fpr)
        result[label] = {
            "threshold": float(threshold),
            "probe_recall": float((scores[is_probe] >= threshold).mean()),
            "false_alarm": {
                name: float((scores[(group == name) & is_val] >= threshold).mean()) for name in real_extras
            },
        }
    return result


def real_group_ablation(
    x: np.ndarray,
    y: np.ndarray,
    group: np.ndarray,
    probe_fake: str,
    extra_real: Sequence[str],
    c: float = 1.0,
    target_fpr: float = 0.05,
    val_fraction: float = 0.2,
    seed: int = 0,
) -> dict[str, dict]:
    """Thêm một số nguồn ảnh THẬT vào huấn luyện có làm mô hình bỏ lọt ảnh AI cùng chủ đề không?

    Trường hợp riêng của `group_ablation` với hai cấu hình: "without" (không thêm) và "with" (thêm `extra_real`).
    Trả về {"without"|"with": {threshold, probe_recall, extra_false_alarm{nguồn: tỉ lệ}}}."""
    result = group_ablation(
        x, y, group, probe_fake, {"without": [], "with": list(extra_real)},
        c=c, target_fpr=target_fpr, val_fraction=val_fraction, seed=seed,
    )
    return {
        label: {
            "threshold": r["threshold"],
            "probe_recall": r["probe_recall"],
            "extra_false_alarm": r["false_alarm"],
        }
        for label, r in result.items()
    }


def generator_holdout_eval(
    x: np.ndarray,
    y: np.ndarray,
    group: np.ndarray,
    c: float = 1.0,
    target_fpr: float = 0.05,
    n_splits: int = 5,
    seed: int = 0,
) -> dict:
    """(A) Gặp bộ sinh ảnh AI chưa từng thấy thì phát hiện tới đâu?

    Mỗi lượt bỏ HẲN một bộ sinh ảnh khỏi huấn luyện. Ảnh thật được chia n_splits phần để ảnh thật dùng
    lúc chấm điểm không nằm trong tập huấn luyện của lượt đó — nhưng mọi NGUỒN ảnh thật đều đã được
    thấy. Câu hỏi về nguồn ảnh thật lạ do real_domain_holdout_eval trả lời (hai hiệu ứng khác nhau,
    đừng gộp: gộp từng làm một bộ sinh ảnh trông như "không phát hiện được" chỉ vì nguồn thật đi kèm lạ)."""
    fake_groups = sorted({g for g, label in zip(group, y, strict=True) if label == 1})
    if len(fake_groups) < 2:
        raise ValueError("cần ít nhất 2 bộ sinh ảnh AI khác nhau để đo khả năng tổng quát hoá")
    real_idx = np.where(y == 0)[0]
    if real_idx.size < 2 * n_splits:
        raise ValueError("quá ít ảnh thật để chia lượt đánh giá")
    splits = list(StratifiedKFold(n_splits, shuffle=True, random_state=seed).split(real_idx, group[real_idx]))
    fake_all = np.where(y == 1)[0]

    folds: list[dict] = []
    for fake_g in fake_groups:
        held_fake = np.where(group == fake_g)[0]
        train_fake = np.setdiff1d(fake_all, held_fake)
        real_scores = np.zeros(real_idx.size)
        fake_scores: list[np.ndarray] = []
        for train_pos, test_pos in splits:
            train = np.concatenate([real_idx[train_pos], train_fake])
            clf = _fit(x[train], y[train], c)
            real_scores[test_pos] = clf.predict_proba(x[real_idx[test_pos]])[:, 1]
            fake_scores.append(clf.predict_proba(x[held_fake])[:, 1])
        fakes = np.concatenate(fake_scores)
        thr = threshold_at_fpr(real_scores, target_fpr)
        labels = np.concatenate([np.zeros(real_scores.size), np.ones(fakes.size)])
        folds.append(
            {
                "held_out_fake": str(fake_g),
                "n_fake": int(held_fake.size),
                "auc": float(roc_auc_score(labels, np.concatenate([real_scores, fakes]))),
                "tpr_at_target_fpr": float((fakes >= thr).mean()),
            }
        )

    # Điểm ngoài-mẫu của ảnh thật dưới mô hình có ĐỦ mọi bộ sinh ảnh — đúng mô hình sẽ triển khai —
    # để chọn ngưỡng sát thực tế.
    oof_real = np.zeros(real_idx.size)
    for train_pos, test_pos in splits:
        train = np.concatenate([real_idx[train_pos], fake_all])
        oof_real[test_pos] = _fit(x[train], y[train], c).predict_proba(x[real_idx[test_pos]])[:, 1]

    return {
        "folds": folds,
        "mean_auc": float(np.mean([f["auc"] for f in folds])),
        "mean_tpr_at_target_fpr": float(np.mean([f["tpr_at_target_fpr"] for f in folds])),
        "target_fpr": target_fpr,
        "oof_real_scores": oof_real,
    }


def newer_generators_eval(
    x: np.ndarray,
    y: np.ndarray,
    group: np.ndarray,
    new_groups: list[str],
    c: float = 1.0,
    target_fpr: float = 0.05,
    n_splits: int = 5,
    seed: int = 0,
) -> dict:
    """(C) Phép đo SÁT THỰC TẾ nhất: huấn luyện chỉ trên bộ sinh ảnh CŨ, thử trên bộ sinh ảnh ĐỜI MỚI.

    `generator_holdout_eval` bỏ từng bộ sinh một nhưng vẫn để các bộ sinh cùng họ trong tập huấn luyện (bỏ
    FLUX.2 mà vẫn có FLUX.1 và FLUX.3 → số đẹp một cách giả tạo). Ở đây TOÀN BỘ nhóm `new_groups` bị bỏ cùng
    lúc — giống tình huống thật: người dùng nộp ảnh từ công cụ ra đời SAU khi mô hình được huấn luyện.
    Ngưỡng đặt ở mức báo động nhầm `target_fpr` trên ảnh thật ngoài-mẫu."""
    fake_groups = {str(g) for g, label in zip(group, y, strict=True) if label == 1}
    unknown = sorted(set(new_groups) - fake_groups)
    if unknown:
        raise ValueError(f"nhóm ảnh AI không có trong dữ liệu: {', '.join(unknown)}")
    train_fake_groups = sorted(fake_groups - set(new_groups))
    if not train_fake_groups:
        raise ValueError("không còn bộ sinh ảnh cũ nào để huấn luyện sau khi bỏ các bộ sinh đời mới")
    real_idx = np.where(y == 0)[0]
    if real_idx.size < 2 * n_splits:
        raise ValueError("quá ít ảnh thật để chia lượt đánh giá")
    train_fake = np.where((y == 1) & np.isin(group, train_fake_groups))[0]
    new_idx = {g: np.where((y == 1) & (group == g))[0] for g in new_groups}

    real_scores = np.zeros(real_idx.size)
    fake_scores: dict[str, list[np.ndarray]] = {g: [] for g in new_groups}
    for train_pos, test_pos in StratifiedKFold(n_splits, shuffle=True, random_state=seed).split(
        real_idx, group[real_idx]
    ):
        train = np.concatenate([real_idx[train_pos], train_fake])
        clf = _fit(x[train], y[train], c)
        real_scores[test_pos] = clf.predict_proba(x[real_idx[test_pos]])[:, 1]
        for g, idx in new_idx.items():
            fake_scores[g].append(clf.predict_proba(x[idx])[:, 1])

    thr = threshold_at_fpr(real_scores, target_fpr)
    rows: list[dict] = []
    for g in new_groups:
        scores = np.mean(fake_scores[g], axis=0)  # mỗi lượt cho 1 điểm/ảnh; lấy trung bình các lượt
        labels = np.concatenate([np.zeros(real_scores.size), np.ones(scores.size)])
        rows.append(
            {
                "generator": str(g),
                "n": int(scores.size),
                "auc": float(roc_auc_score(labels, np.concatenate([real_scores, scores]))),
                "tpr_at_target_fpr": float((scores >= thr).mean()),
            }
        )
    return {
        "generators": rows,
        "train_fake_groups": train_fake_groups,
        "mean_auc": float(np.mean([r["auc"] for r in rows])),
        "mean_tpr_at_target_fpr": float(np.mean([r["tpr_at_target_fpr"] for r in rows])),
        "target_fpr": target_fpr,
    }


def real_domain_holdout_eval(
    x: np.ndarray,
    y: np.ndarray,
    group: np.ndarray,
    c: float = 1.0,
    target_fpr: float = 0.05,
    seed: int = 0,
) -> list[dict]:
    """(B) Gặp NGUỒN ẢNH THẬT chưa từng thấy thì báo động nhầm bao nhiêu?

    Đây là phép đo quan trọng nhất với ứng dụng: ảnh sạt lở/ngập lụt thật của người dân là một miền
    ảnh thật mà tập huấn luyện công khai hầu như không có. Mỗi lượt bỏ hẳn một nguồn ảnh thật, đặt ngưỡng
    ở mức báo động nhầm target_fpr trên ảnh thật ĐÃ thấy (phần dành riêng, không huấn luyện), rồi đếm tỉ
    lệ ảnh của nguồn bị bỏ bị gắn cờ. Lý tưởng ≈ target_fpr; cao hơn nhiều nghĩa là mô hình đang nhận ra
    "ảnh giống tập huấn luyện" chứ chưa phải dấu vết ảnh AI."""
    real_groups = sorted({g for g, label in zip(group, y, strict=True) if label == 0})
    if len(real_groups) < 2:
        raise ValueError("cần ít nhất 2 nguồn ảnh thật khác nhau để đo báo động nhầm ở miền lạ")
    rng = np.random.default_rng(seed)
    everything = np.arange(len(y))
    out: list[dict] = []
    for real_g in real_groups:
        held = np.where((group == real_g) & (y == 0))[0]
        other_real = np.where((y == 0) & (group != real_g))[0]
        val = rng.choice(other_real, size=max(1, other_real.size // 5), replace=False)
        train = np.setdiff1d(everything, np.concatenate([held, val]))
        clf = _fit(x[train], y[train], c)
        thr = threshold_at_fpr(clf.predict_proba(x[val])[:, 1], target_fpr)
        out.append(
            {
                "held_out_real": str(real_g),
                "n": int(held.size),
                "flagged_fraction": float((clf.predict_proba(x[held])[:, 1] >= thr).mean()),
            }
        )
    return out


def fit_final_head(x: np.ndarray, y: np.ndarray, c: float, threshold: float, meta: dict) -> LinearHead:
    clf = _fit(x, y, c)
    return LinearHead(
        weights=clf.coef_[0].astype(np.float32),
        bias=float(clf.intercept_[0]),
        threshold=float(threshold),
        meta=meta,
    )


def shortcut_audit(size_meta: np.ndarray, y: np.ndarray, group: np.ndarray, folds: int = 5) -> float:
    """AUC khi chỉ nhìn (rộng, cao, dung lượng) — KHÔNG nhìn nội dung ảnh.

    Gần 0.5 là tốt. Cao (≳ 0.7) nghĩa là tập dữ liệu lệch: ảnh thật và ảnh AI khác nhau ở kích
    thước/dung lượng nên mô hình có thể gian lận bằng lối tắt đó, số liệu không còn đáng tin."""
    meta = np.asarray(size_meta, dtype=np.float64)
    w, h, nbytes = meta[:, 0], meta[:, 1], meta[:, 2]
    feats = np.column_stack([np.log(w), np.log(h), np.log(nbytes / (w * h)), w / h])
    feats = (feats - feats.mean(axis=0)) / (feats.std(axis=0) + 1e-9)

    n_groups = len(set(group))
    splitter = GroupKFold(n_splits=min(folds, n_groups))
    oof = np.zeros(len(y))
    for train, test in splitter.split(feats, y, group):
        if len(set(y[train])) < 2:
            oof[test] = 0.5
            continue
        oof[test] = _fit(feats[train], y[train], 1.0).predict_proba(feats[test])[:, 1]
    return float(roc_auc_score(y, oof))
