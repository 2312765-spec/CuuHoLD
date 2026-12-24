"""Xuất đầu phân loại sang JSON cho bản chạy bằng Node (lite/).

    python -m scripts.export_lite --model artifacts/model --out lite/model/head.json
"""

from __future__ import annotations

import argparse
import base64
import json
from pathlib import Path

from ai_detector.head import load_head

# Bản Node chỉ cài đúng một cấu hình; khác đi thì điểm ra vẫn là số trong 0..1 nhưng vô nghĩa.
REQUIRED_META = {
    "backbone": "ViT-B-32-quickgelu",
    "pretrained": "openai",
    "feature_set": "final",
    "crop_mode": "resize",
}


def export_lite(model_dir: Path, out: Path) -> None:
    head = load_head(model_dir)
    for key, expected in REQUIRED_META.items():
        if head.meta.get(key) != expected:
            raise ValueError(f"bản Node cần {key}={expected!r}, mô hình này có {head.meta.get(key)!r}")
    payload = {
        "threshold": head.threshold,
        "meta": head.meta,
        "bias": head.bias,
        "weights": base64.b64encode(head.weights.astype("<f4").tobytes()).decode("ascii"),
    }
    out.write_text(json.dumps(payload, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--model", type=Path, default=Path("artifacts/model"))
    ap.add_argument("--out", type=Path, default=Path("lite/model/head.json"))
    args = ap.parse_args()
    export_lite(args.model, args.out)
    print(f"Đã ghi {args.out}")


if __name__ == "__main__":
    main()
