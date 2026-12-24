"""Đầu phân loại tuyến tính (hồi quy logistic) trên vector đặc trưng đã chuẩn hoá L2.

Lưu bằng .npz + .json, KHÔNG dùng pickle/joblib: nạp file mô hình mà chạy được mã tuỳ ý là lỗ hổng
(file mô hình thường được copy qua lại giữa các máy)."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

NPZ_NAME = "head.npz"
JSON_NAME = "head.json"


@dataclass(frozen=True)
class LinearHead:
    weights: np.ndarray  # (d,)
    bias: float
    threshold: float  # ngưỡng cảnh báo gợi ý (chọn theo tỉ lệ báo động nhầm mục tiêu)
    meta: dict = field(default_factory=dict)

    @property
    def dim(self) -> int:
        return int(self.weights.shape[0])

    def predict_proba(self, embeddings: np.ndarray) -> np.ndarray:
        x = np.atleast_2d(np.asarray(embeddings, dtype=np.float32))
        if x.shape[1] != self.dim:
            raise ValueError(f"sai số chiều đặc trưng: nhận {x.shape[1]}, mô hình cần {self.dim}")
        z = x @ self.weights + self.bias
        # sigmoid ổn định số học (không tràn exp với |z| lớn)
        return np.where(z >= 0, 1 / (1 + np.exp(-np.abs(z))), np.exp(-np.abs(z)) / (1 + np.exp(-np.abs(z))))


def save_head(head: LinearHead, directory: Path) -> None:
    directory.mkdir(parents=True, exist_ok=True)
    np.savez(directory / NPZ_NAME, weights=head.weights.astype(np.float32), bias=np.float32(head.bias))
    (directory / JSON_NAME).write_text(
        json.dumps({"threshold": head.threshold, "meta": head.meta}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )


def load_head(directory: Path) -> LinearHead:
    npz_path, json_path = directory / NPZ_NAME, directory / JSON_NAME
    if not npz_path.is_file() or not json_path.is_file():
        raise FileNotFoundError(f"thiếu {NPZ_NAME} hoặc {JSON_NAME} trong {directory}")
    # allow_pickle=False: file chứa mảng đối tượng sẽ bị từ chối thay vì thực thi.
    with np.load(npz_path, allow_pickle=False) as data:
        weights = np.asarray(data["weights"], dtype=np.float32)
        bias = float(data["bias"])
    info = json.loads(json_path.read_text(encoding="utf-8"))
    return LinearHead(weights=weights, bias=bias, threshold=float(info["threshold"]), meta=info.get("meta", {}))
