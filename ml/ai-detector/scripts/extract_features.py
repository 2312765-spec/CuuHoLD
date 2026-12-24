"""Bước 1+2: quét thư mục dữ liệu, chuẩn hoá ảnh như app, trích đặc trưng CLIP, ghi file .npz.

    python -m scripts.extract_features --data data --out cache/features.npz \
        --backbone ViT-B-32-quickgelu --pretrained openai

`--pretrained` là tên thẻ của open_clip (ví dụ "openai") hoặc ĐƯỜNG DẪN tới file trọng số đã tải
sẵn (dùng khi máy không truy cập được Hugging Face).
"""

from __future__ import annotations

import argparse
from collections import Counter
from pathlib import Path

from ai_detector.dataset import extract_features, save_features, scan_dataset
from ai_detector.features import ClipEmbedder


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", type=Path, default=Path("data"))
    ap.add_argument("--out", type=Path, default=Path("cache/features.npz"))
    ap.add_argument("--backbone", default="ViT-B-32-quickgelu")
    ap.add_argument("--pretrained", default="openai")
    ap.add_argument("--crop-mode", choices=["resize", "native"], default="resize",
                    help="resize = CLIP mặc định; native = cắt 224x224 giữa theo điểm ảnh gốc")
    ap.add_argument("--feature-set", choices=["final", "multilayer"], default="final",
                    help="final = vector cuối của CLIP; multilayer = CLS token của mọi khối (ít phụ thuộc ngữ nghĩa)")
    ap.add_argument("--fake-jpeg-prepass", action="store_true",
                    help="nén JPEG ngẫu nhiên (q60–98) ảnh AI trước khi chuẩn hoá để loại lối tắt lịch sử nén")
    ap.add_argument("--max-per-group", type=int, default=None, help="giới hạn số ảnh mỗi nguồn/bộ sinh ảnh")
    ap.add_argument("--batch-size", type=int, default=16)
    ap.add_argument("--seed", type=int, default=0)
    args = ap.parse_args()

    samples = scan_dataset(args.data, max_per_group=args.max_per_group, seed=args.seed)
    if not samples:
        raise SystemExit(f"Không tìm thấy ảnh nào trong {args.data}/real/* và {args.data}/fake/*")
    print("Số ảnh theo nhóm (sau khi bỏ trùng/nhãn xung đột):")
    for group, n in sorted(Counter(s.group for s in samples).items()):
        print(f"  {group:40s} {n}")

    embedder = ClipEmbedder(args.backbone, args.pretrained, batch_size=args.batch_size, crop_mode=args.crop_mode,
                           feature_set=args.feature_set)
    feats = extract_features(
        samples, embedder, batch_size=args.batch_size, backbone=args.backbone, pretrained=args.pretrained,
        crop_mode=args.crop_mode, feature_set=args.feature_set,
        fake_jpeg_prepass=args.fake_jpeg_prepass,
    )
    save_features(feats, args.out)
    print(f"Đã ghi {feats.x.shape[0]} vector ({feats.x.shape[1]} chiều) vào {args.out}")
    if feats.skipped:
        print(f"Bỏ qua {len(feats.skipped)} file không đọc được, ví dụ: {feats.skipped[:3]}")


if __name__ == "__main__":
    main()
