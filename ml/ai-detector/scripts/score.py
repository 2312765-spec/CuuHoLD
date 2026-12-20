"""Chấm điểm vài ảnh bằng mô hình đã huấn luyện (kiểm tra bằng mắt trước khi đưa vào dịch vụ).

    python -m scripts.score --model artifacts/model ảnh1.jpg ảnh2.png
"""

from __future__ import annotations

import argparse
from pathlib import Path

from ai_detector.features import ClipEmbedder
from ai_detector.head import load_head
from ai_detector.preprocess import ImageRejected, decode_normalized


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--model", type=Path, default=Path("artifacts/model"))
    ap.add_argument("--weights", default=None, help="đường dẫn trọng số backbone nếu không lấy từ mô hình")
    ap.add_argument("images", nargs="+", type=Path)
    args = ap.parse_args()

    head = load_head(args.model)
    embedder = ClipEmbedder(
        str(head.meta["backbone"]),
        args.weights or str(head.meta["pretrained"]),
        crop_mode=str(head.meta.get("crop_mode", "resize")),
        feature_set=str(head.meta.get("feature_set", "final")),
    )
    for path in args.images:
        try:
            image = decode_normalized(path.read_bytes())
        except (ImageRejected, OSError) as exc:
            print(f"{path}: bỏ qua ({exc})")
            continue
        p = float(head.predict_proba(embedder.embed([image]))[0])
        flag = "NGHI ẢNH AI" if p >= head.threshold else "không gắn cờ"
        print(f"{path}: ai_probability={p:.3f}  ({flag}, ngưỡng gợi ý {head.threshold:.3f})")


if __name__ == "__main__":
    main()
