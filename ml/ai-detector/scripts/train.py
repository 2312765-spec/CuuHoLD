"""Bước 3: huấn luyện đầu phân loại + đo khả năng tổng quát hoá + ghi mô hình và báo cáo.

    python -m scripts.train --features cache/features.npz --out artifacts/model

Nếu dữ liệu không đủ để đo (ít hơn 2 bộ sinh ảnh hoặc 2 nguồn ảnh thật) thì dừng và KHÔNG ghi đè
mô hình cũ.
"""

from __future__ import annotations

import argparse
from pathlib import Path

from ai_detector.pipeline import summarize, train_from_features


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--features", type=Path, default=Path("cache/features.npz"))
    ap.add_argument("--out", type=Path, default=Path("artifacts/model"))
    ap.add_argument("--c", type=float, default=1.0, help="nghịch đảo độ điều chuẩn (nhỏ = điều chuẩn mạnh)")
    ap.add_argument("--target-fpr", type=float, default=0.05, help="tỉ lệ ảnh THẬT bị gắn cờ nhầm chấp nhận được")
    ap.add_argument("--backbone", default=None, help="mặc định lấy từ file đặc trưng")
    ap.add_argument("--pretrained", default=None, help="mặc định lấy từ file đặc trưng")
    ap.add_argument(
        "--new-generators", default="",
        help="các bộ sinh ảnh coi là ĐỜI MỚI, phân tách bằng dấu phẩy (VD flux2_klein,z_image_turbo): đo (C) xem "
        "mô hình học từ bộ sinh cũ có bắt được chúng không. Mô hình ghi ra vẫn học từ mọi dữ liệu.",
    )
    args = ap.parse_args()

    try:
        report = train_from_features(
            args.features, args.out, c=args.c, target_fpr=args.target_fpr,
            backbone=args.backbone, pretrained=args.pretrained,
            new_generators=[g.strip() for g in args.new_generators.split(",") if g.strip()],
        )
    except ValueError as exc:
        raise SystemExit(f"Không huấn luyện được: {exc}") from exc
    print(summarize(report))
    print(f"\nĐã ghi mô hình và report.json vào {args.out}")


if __name__ == "__main__":
    main()
