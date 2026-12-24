r"""Đối chứng: thêm nhóm ảnh vào huấn luyện làm mô hình bắt ảnh AI cùng chủ đề tốt lên hay tệ đi?

Hai cách dùng. (1) Chỉ thêm ảnh THẬT — so "không có" với "có":

    python -m scripts.ablate --features cache/features.npz --probe-fake fake:flux2_fire \
        --extra-real real:disastervqa_medic,real:flood_closeview

(2) Nhiều cấu hình tuỳ ý, mỗi `--config TÊN=nhóm,nhóm` (có thể là nhóm ẢNH AI, ví dụ cặp ảnh cùng nội dung):

    python -m scripts.ablate --features cache/features.npz --probe-fake fake:flux2_fire \
        --config nen= --config them_that=real:disastervqa_medic \
        --config them_that_va_cap=real:disastervqa_medic,real:aligned_ctrl,fake:aligned_vae_sd

Nhóm AI `--probe-fake` không bao giờ vào huấn luyện; ngưỡng cố định ở FPR mục tiêu trên ảnh thật nền.
Xem `ai_detector.training.group_ablation` / `real_group_ablation`.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from ai_detector.dataset import load_features
from ai_detector.training import group_ablation, real_group_ablation


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--features", type=Path, required=True)
    ap.add_argument("--probe-fake", required=True, help="nhóm ảnh AI dùng để thử, VD fake:flux2_fire")
    ap.add_argument("--extra-real", help="các nguồn ảnh thật thêm vào, phân tách bằng dấu phẩy (cách 1)")
    ap.add_argument("--config", action="append", default=[], metavar="TÊN=nhóm,nhóm",
                    help="một cấu hình huấn luyện (cách 2); lặp lại nhiều lần; vế phải có thể để trống")
    ap.add_argument("--target-fpr", type=float, default=0.05)
    ap.add_argument("--c", type=float, default=1.0)
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--out", type=Path, help="ghi kết quả JSON (tuỳ chọn)")
    args = ap.parse_args()

    feats = load_features(args.features)
    if args.config:
        configs: dict[str, list[str]] = {}
        for item in args.config:
            name, sep, groups = item.partition("=")
            if not name.strip() or not sep:
                raise SystemExit(f"--config sai định dạng ở {item!r}; cần dạng TÊN=nhóm,nhóm")
            configs[name.strip()] = [g.strip() for g in groups.split(",") if g.strip()]
        try:
            result = group_ablation(
                feats.x, feats.y, feats.group, args.probe_fake, configs,
                c=args.c, target_fpr=args.target_fpr, seed=args.seed,
            )
        except ValueError as exc:
            raise SystemExit(f"Không chạy được: {exc}") from exc
        for name, r in result.items():
            print(f"[{name}] ngưỡng {r['threshold']:.3f} | bắt được {args.probe_fake}: {r['probe_recall'] * 100:.1f}%")
            for group_name, rate in r["false_alarm"].items():
                print(f"    báo động nhầm {group_name}: {rate * 100:.1f}%")
    elif args.extra_real:
        extra = [name.strip() for name in args.extra_real.split(",") if name.strip()]
        result = real_group_ablation(
            feats.x, feats.y, feats.group, args.probe_fake, extra,
            c=args.c, target_fpr=args.target_fpr, seed=args.seed,
        )
        for label, title in (("without", "KHÔNG có các nguồn ảnh thật thêm"), ("with", "CÓ các nguồn ảnh thật thêm")):
            r = result[label]
            print(f"{title}: ngưỡng {r['threshold']:.3f} | bắt được {args.probe_fake}: {r['probe_recall'] * 100:.1f}%")
            for name, rate in r["extra_false_alarm"].items():
                print(f"    báo động nhầm {name}: {rate * 100:.1f}%")
    else:
        raise SystemExit("cần --extra-real hoặc ít nhất một --config")
    if args.out:
        args.out.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
