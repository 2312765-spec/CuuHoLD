"""Đối chứng: thêm một số nguồn ảnh THẬT vào huấn luyện có làm mô hình bỏ lọt ảnh AI cùng chủ đề không?

    python -m scripts.ablate --features cache/features.npz --probe-fake fake:flux2_fire \
        --extra-real real:disastervqa_medic,real:flood_closeview

Huấn luyện hai lần (không có / có các nguồn `--extra-real`), nhóm AI `--probe-fake` không bao giờ vào huấn luyện;
ngưỡng cố định ở FPR mục tiêu trên ảnh thật còn lại. Xem `ai_detector.training.real_group_ablation`.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from ai_detector.dataset import load_features
from ai_detector.training import real_group_ablation


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--features", type=Path, required=True)
    ap.add_argument("--probe-fake", required=True, help="nhóm ảnh AI dùng để thử, VD fake:flux2_fire")
    ap.add_argument("--extra-real", required=True, help="các nguồn ảnh thật thêm vào, phân tách bằng dấu phẩy")
    ap.add_argument("--target-fpr", type=float, default=0.05)
    ap.add_argument("--c", type=float, default=1.0)
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--out", type=Path, help="ghi kết quả JSON (tuỳ chọn)")
    args = ap.parse_args()

    feats = load_features(args.features)
    extra = [name.strip() for name in args.extra_real.split(",") if name.strip()]
    result = real_group_ablation(
        feats.x, feats.y, feats.group, args.probe_fake, extra, c=args.c, target_fpr=args.target_fpr, seed=args.seed
    )
    for label, title in (("without", "KHÔNG có các nguồn ảnh thật thêm"), ("with", "CÓ các nguồn ảnh thật thêm")):
        r = result[label]
        print(f"{title}: ngưỡng {r['threshold']:.3f} | bắt được {args.probe_fake}: {r['probe_recall'] * 100:.1f}%")
        for name, rate in r["extra_false_alarm"].items():
            print(f"    báo động nhầm {name}: {rate * 100:.1f}%")
    if args.out:
        args.out.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
