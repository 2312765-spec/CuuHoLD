"""Gộp nhiều tệp đặc trưng (.npz) thành một — chỉ trích đặc trưng cho dữ liệu MỚI rồi nối vào bản cũ.

    python -m scripts.merge_features cache/cu.npz cache/moi.npz --out cache/gop.npz

Các tệp phải cùng backbone / bộ trọng số / chế độ cắt / bộ đặc trưng / tiền xử lý ảnh giả, nếu không sẽ dừng với lỗi.
"""

from __future__ import annotations

import argparse
from pathlib import Path

from ai_detector.dataset import load_features, merge_features, save_features


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("inputs", nargs="+", type=Path, help="ít nhất hai tệp .npz")
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()
    if len(args.inputs) < 2:
        ap.error("cần ít nhất hai tệp đặc trưng để gộp")

    merged = load_features(args.inputs[0])
    for path in args.inputs[1:]:
        before = len(merged.y)
        merged = merge_features(merged, load_features(path))
        print(f"{path.name}: +{len(merged.y) - before} ảnh")
    save_features(merged, args.out)
    print(f"Đã ghi {len(merged.y)} ảnh ({int((merged.y == 1).sum())} giả) → {args.out}")


if __name__ == "__main__":
    main()
