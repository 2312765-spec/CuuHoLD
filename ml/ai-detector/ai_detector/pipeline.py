"""Huấn luyện đầu-cuối từ file đặc trưng và ghi mô hình + báo cáo.

Thứ tự CỐ Ý: đo khả năng tổng quát hoá TRƯỚC, ghi file SAU. Nếu dữ liệu không đủ để đo (ví dụ chỉ có
một bộ sinh ảnh) thì ném lỗi và mô hình đang chạy ở thư mục đầu ra được giữ nguyên — không bao giờ
thay mô hình cũ bằng mô hình chưa kiểm chứng.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Sequence
from datetime import UTC, datetime
from pathlib import Path

from ai_detector.dataset import Features, load_features
from ai_detector.head import save_head
from ai_detector.training import (
    fit_final_head,
    generator_holdout_eval,
    newer_generators_eval,
    real_domain_holdout_eval,
    shortcut_audit,
    threshold_at_fpr,
)

SHORTCUT_WARN_AUC = 0.7
WEAK_GENERALISATION_AUC = 0.75
UNSEEN_DOMAIN_FLAGGED_WARN = 0.20  # báo động nhầm ở miền ảnh thật lạ cao hơn mức này thì cảnh báo mạnh
NEW_GENERATOR_TPR_WARN = 0.5  # bắt được ít hơn một nửa ảnh của bộ sinh đời mới (ở FPR mục tiêu) thì cảnh báo
SMALL_DATA_PER_CLASS = 500


def _resolve(name: str, given: str | None, recorded: str) -> str:
    """Lấy tên backbone từ file đặc trưng; nếu người dùng nhập tay thì phải khớp với file."""
    if given and recorded and given != recorded:
        raise ValueError(
            f"{name} nhập tay ('{given}') không khớp với bộ đã dùng để trích đặc trưng ('{recorded}')"
        )
    value = given or recorded
    if not value:
        raise ValueError(f"không biết {name}: file đặc trưng không ghi và bạn cũng chưa truyền vào")
    return value


def train_from_features(
    features: Path | Features,
    out_dir: Path,
    c: float,
    target_fpr: float,
    backbone: str | None = None,
    pretrained: str | None = None,
    new_generators: Sequence[str] = (),
) -> dict:
    """`new_generators`: các bộ sinh ảnh coi là "ra đời sau khi huấn luyện" (VD flux2_klein). Chúng bị bỏ HẲN
    khỏi một lượt huấn luyện riêng để đo xem mô hình bắt được ảnh của công cụ mới tới đâu (phép đo (C)); mô hình
    ghi ra đĩa vẫn được huấn luyện trên MỌI dữ liệu."""
    feats = load_features(features) if isinstance(features, Path) else features
    backbone = _resolve("backbone", backbone, feats.backbone)
    pretrained = _resolve("pretrained", pretrained, feats.pretrained)
    x, y, group = feats.x, feats.y, feats.group
    n_real, n_fake = int((y == 0).sum()), int((y == 1).sum())

    cv = generator_holdout_eval(x, y, group, c=c, target_fpr=target_fpr)  # ném lỗi sớm nếu dữ liệu thiếu
    domains = real_domain_holdout_eval(x, y, group, c=c, target_fpr=target_fpr)
    worst = max(domains, key=lambda r: r["flagged_fraction"])
    newer = None
    if new_generators:
        names = [g if ":" in g else f"fake:{g}" for g in new_generators]
        newer = newer_generators_eval(x, y, group, new_groups=names, c=c, target_fpr=target_fpr)
    threshold = min(threshold_at_fpr(cv["oof_real_scores"], target_fpr), 1.0)
    shortcut_auc = shortcut_audit(feats.size_meta, y, group)

    warnings: list[str] = []
    if shortcut_auc > SHORTCUT_WARN_AUC:
        warnings.append(
            f"Chỉ nhìn kích thước/dung lượng ảnh đã đoán được nhãn (AUC {shortcut_auc:.2f}): tập dữ liệu "
            "lệch giữa ảnh thật và ảnh AI nên mô hình có thể học lối tắt, số liệu không đáng tin. "
            "Hãy cân bằng kích thước/nguồn giữa hai lớp."
        )
    if cv["mean_auc"] < WEAK_GENERALISATION_AUC:
        warnings.append(
            f"Khả năng tổng quát hoá sang bộ sinh ảnh chưa từng thấy yếu (AUC trung bình {cv['mean_auc']:.2f}). "
            "Thêm bộ sinh ảnh đa dạng hơn trước khi dùng."
        )
    if worst["flagged_fraction"] > UNSEEN_DOMAIN_FLAGGED_WARN:
        warnings.append(
            f"Gặp nguồn ảnh THẬT chưa từng thấy ({worst['held_out_real']}), mô hình gắn cờ nhầm "
            f"{worst['flagged_fraction']:.0%} ảnh thật (mục tiêu {target_fpr:.0%}). Ảnh hiện trường thật của người "
            "dân là một miền như vậy: KHÔNG nên triển khai khi chưa thêm ảnh thật thuộc miền đó và đo lại."
        )
    if newer is not None and newer["mean_tpr_at_target_fpr"] < NEW_GENERATOR_TPR_WARN:
        warnings.append(
            f"Với bộ sinh ảnh đời mới chưa từng thấy ({', '.join(r['generator'] for r in newer['generators'])}) "
            f"mô hình chỉ bắt được {newer['mean_tpr_at_target_fpr']:.0%} ảnh AI khi chấp nhận gắn cờ nhầm "
            f"{target_fpr:.0%} ảnh thật (AUC {newer['mean_auc']:.2f}). Công cụ sinh ảnh mới hơn dữ liệu huấn luyện "
            "sẽ lọt phần lớn — cần huấn luyện lại định kỳ với ảnh từ các công cụ người dùng thật sự dùng."
        )
    if min(n_real, n_fake) < SMALL_DATA_PER_CLASS:
        warnings.append(
            f"Dữ liệu ít (thật {n_real}, AI {n_fake}; nên ≥ {SMALL_DATA_PER_CLASS} mỗi lớp): "
            "các chỉ số có độ bất định lớn."
        )

    fingerprint = hashlib.sha256("".join(sorted(feats.sha.tolist())).encode()).hexdigest()[:8]
    created = datetime.now(UTC)
    version = f"{backbone}-{created:%Y%m%d}-{fingerprint}"
    head = fit_final_head(
        x,
        y,
        c=c,
        threshold=threshold,
        meta={
            "version": version,
            "backbone": backbone,
            "pretrained": pretrained,
            "crop_mode": feats.crop_mode,
            "feature_set": feats.feature_set,
            "fake_jpeg_prepass": feats.fake_jpeg_prepass,
            "c": c,
            "target_fpr": target_fpr,
            "trained_on": {"real": n_real, "fake": n_fake},
            "created_utc": created.isoformat(timespec="seconds"),
        },
    )

    report = {
        "version": version,
        "threshold": threshold,
        "shortcut_auc": shortcut_auc,
        "warnings": warnings,
        "data": {
            "n_real": n_real,
            "n_fake": n_fake,
            "groups": {str(g): int((group == g).sum()) for g in sorted(set(group.tolist()))},
            "skipped_files": len(feats.skipped),
        },
        "generator_holdout": {k: v for k, v in cv.items() if k != "oof_real_scores"},
        "real_domain_holdout": domains,
        "worst_real_domain_flagged": worst["flagged_fraction"],
        "oof_real_false_alarm_at_threshold": float((cv["oof_real_scores"] >= threshold).mean()),
        **({"new_generator_holdout": newer} if newer is not None else {}),
        "note": (
            "Chỉ số đo bằng cách giữ lại nguyên một bộ sinh ảnh + một nguồn ảnh thật mỗi lượt. "
            "Ảnh app thu bằng camera điện thoại sẽ khác phân phối ảnh trong tập huấn luyện — "
            "phải đo lại trên ảnh chụp thật trong app trước khi tin vào ngưỡng."
        ),
    }

    save_head(head, out_dir)
    (out_dir / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return report


def summarize(report: dict) -> str:
    cv = report["generator_holdout"]
    lines = [
        f"Mô hình {report['version']}",
        f"  Dữ liệu: {report['data']['n_real']} ảnh thật, {report['data']['n_fake']} ảnh AI",
        f"  AUC trung bình (giữ lại bộ sinh ảnh): {cv['mean_auc']:.3f}",
        f"  TPR tại FPR {cv['target_fpr']:.0%}: {cv['mean_tpr_at_target_fpr']:.3f}",
        f"  Ngưỡng gợi ý cho AI_IMAGE_DETECTOR_THRESHOLD: {report['threshold']:.3f}",
        f"  AUC chỉ-từ-kích-thước (càng gần 0.5 càng tốt): {report['shortcut_auc']:.3f}",
    ]
    for fold in cv["folds"]:
        lines.append(
            f"    - (A) bộ sinh ảnh lạ {fold['held_out_fake']}: "
            f"AUC {fold['auc']:.3f}, TPR {fold['tpr_at_target_fpr']:.3f}"
        )
    lines.append(f"  (B) báo động nhầm ở nguồn ảnh thật CHƯA từng thấy (mục tiêu {cv['target_fpr']:.0%}):")
    for dom in report["real_domain_holdout"]:
        lines.append(f"    - {dom['held_out_real']} ({dom['n']} ảnh): {dom['flagged_fraction']:.1%}")
    newer = report.get("new_generator_holdout")
    if newer:
        lines.append(
            f"  (C) bộ sinh ảnh ĐỜI MỚI, huấn luyện chỉ trên {len(newer['train_fake_groups'])} bộ sinh cũ "
            f"(AUC TB {newer['mean_auc']:.3f}, bắt được {newer['mean_tpr_at_target_fpr']:.1%} "
            f"ở FPR {newer['target_fpr']:.0%}):"
        )
        for row in newer["generators"]:
            lines.append(
                f"    - {row['generator']} ({row['n']} ảnh): AUC {row['auc']:.3f}, "
                f"bắt được {row['tpr_at_target_fpr']:.1%}"
            )
    lines += [f"  ⚠ {w}" for w in report["warnings"]]
    return "\n".join(lines)
