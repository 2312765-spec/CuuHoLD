"""Dịch vụ HTTP bọc mô hình, đúng hợp đồng của backend NestJS (HttpAiImageDetector):

    POST /detect   body = nguyên byte ảnh, Content-Type: image/jpeg|png|webp
                   (tuỳ chọn) Authorization: Bearer <DETECTOR_API_KEY>
    →  200 { "ai_probability": 0..1, "model_version": "..." }

Backend chỉ đọc `ai_probability`, bỏ qua các trường khác; quá 8 giây hoặc lỗi thì backend coi như
"chưa kiểm tra" (không bao giờ suy ra ảnh sạch), nên dịch vụ này không cần cố giấu lỗi.
Kết quả chỉ là TÍN HIỆU cho quản trị viên — dịch vụ không tự quyết định duyệt hay từ chối ảnh.
"""

from __future__ import annotations

import asyncio
import hmac
import os
from pathlib import Path
from typing import Protocol

import numpy as np
from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from PIL import Image

from ai_detector.head import LinearHead, load_head
from ai_detector.preprocess import ImageRejected, decode_normalized

ALLOWED_TYPES = {"image/jpeg", "image/png", "image/webp"}
DEFAULT_MAX_BYTES = 5 * 1024 * 1024  # backend đã giới hạn 2MB/ảnh; dư địa cho client khác
# Mỗi lần suy luận chiếm hết CPU: xếp hàng thay vì chạy song song làm chậm tất cả cùng lúc.
MAX_CONCURRENT_INFERENCES = 1


class Embedder(Protocol):
    dim: int

    def embed(self, images: list[Image.Image]) -> np.ndarray: ...


def create_app(
    embedder: Embedder,
    head: LinearHead,
    api_key: str | None,
    max_bytes: int = DEFAULT_MAX_BYTES,
) -> FastAPI:
    if embedder.dim != head.dim:
        raise ValueError(f"bộ trích đặc trưng ({embedder.dim} chiều) không khớp mô hình ({head.dim} chiều)")

    app = FastAPI(title="Bộ phát hiện ảnh do AI tạo", docs_url=None, redoc_url=None)
    gate = asyncio.Semaphore(MAX_CONCURRENT_INFERENCES)
    version = str(head.meta.get("version", "unknown"))

    def _check_key(request: Request) -> None:
        if api_key is None:
            return
        header = request.headers.get("authorization", "")
        supplied = header[7:] if header.lower().startswith("bearer ") else ""
        # So sánh thời gian không đổi để không lộ khoá qua độ trễ.
        if not hmac.compare_digest(supplied.encode(), api_key.encode()):
            raise HTTPException(status_code=401, detail="thiếu hoặc sai khoá truy cập")

    def _score(raw: bytes) -> float:
        image = decode_normalized(raw)
        return float(head.predict_proba(embedder.embed([image]))[0])

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "ok", "model_version": version}

    @app.post("/detect")
    async def detect(request: Request) -> dict[str, float | str]:
        _check_key(request)
        content_type = request.headers.get("content-type", "").split(";")[0].strip().lower()
        if content_type not in ALLOWED_TYPES:
            raise HTTPException(status_code=415, detail="chỉ nhận ảnh jpeg, png hoặc webp")
        declared = request.headers.get("content-length")
        if declared is not None and declared.isdigit() and int(declared) > max_bytes:
            raise HTTPException(status_code=413, detail="ảnh quá lớn")
        raw = await request.body()
        if not raw:
            raise HTTPException(status_code=400, detail="thân yêu cầu rỗng")
        if len(raw) > max_bytes:
            raise HTTPException(status_code=413, detail="ảnh quá lớn")
        async with gate:
            try:
                probability = await run_in_threadpool(_score, raw)
            except ImageRejected as exc:
                raise HTTPException(status_code=422, detail="ảnh không hợp lệ") from exc
        return {"ai_probability": probability, "model_version": version}

    return app


def build_from_env() -> FastAPI:
    """Điểm vào cho `uvicorn service.app:app`: đọc cấu hình từ biến môi trường."""
    from ai_detector.features import ClipEmbedder  # nạp muộn: test không cần torch

    model_dir = Path(os.environ.get("DETECTOR_MODEL_DIR", "artifacts/model"))
    head = load_head(model_dir)
    embedder = ClipEmbedder(
        model_name=str(head.meta["backbone"]),
        pretrained=os.environ.get("DETECTOR_BACKBONE_WEIGHTS", str(head.meta["pretrained"])),
        crop_mode=str(head.meta.get("crop_mode", "resize")),  # hai tham số này PHẢI giống lúc huấn luyện
        feature_set=str(head.meta.get("feature_set", "final")),
    )
    return create_app(embedder, head, api_key=os.environ.get("DETECTOR_API_KEY") or None)


def __getattr__(name: str) -> FastAPI:
    # `app` chỉ được dựng khi uvicorn thật sự cần, để import module này trong test không nạp mô hình.
    if name == "app":
        return build_from_env()
    raise AttributeError(name)
