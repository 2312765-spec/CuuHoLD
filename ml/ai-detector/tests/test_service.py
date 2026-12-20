"""Dịch vụ HTTP phải đúng HỢP ĐỒNG mà backend NestJS gọi (HttpAiImageDetector trong
backend/src/hazard-reports/verification/ai-detection.ts): POST nguyên byte ảnh với Content-Type
ảnh, tuỳ chọn Authorization Bearer, trả JSON { "ai_probability": 0..1 }."""

import io

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from ai_detector.head import LinearHead
from service.app import create_app


class FakeEmbedder:
    """Không cần torch/CLIP: vector đặc trưng suy ra từ độ sáng trung bình của ảnh."""

    dim = 4

    def embed(self, images: list[Image.Image]) -> np.ndarray:
        out = []
        for im in images:
            m = float(np.asarray(im, dtype=np.float32).mean()) / 255.0
            out.append([m, 1 - m, m * m, 1.0])
        v = np.array(out, dtype=np.float32)
        return v / np.linalg.norm(v, axis=1, keepdims=True)


def _jpeg(color: tuple[int, int, int], size: tuple[int, int] = (64, 48)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, "JPEG")
    return buf.getvalue()


@pytest.fixture
def client() -> TestClient:
    head = LinearHead(
        weights=np.array([4.0, -4.0, 0.0, 0.0], dtype=np.float32),
        bias=0.0,
        threshold=0.6,
        meta={"version": "test-model"},
    )
    return TestClient(create_app(FakeEmbedder(), head, api_key="khoa-bi-mat"))


AUTH = {"Authorization": "Bearer khoa-bi-mat"}


def test_tra_ai_probability_trong_0_1_dung_hop_dong(client: TestClient) -> None:
    res = client.post("/detect", content=_jpeg((250, 250, 250)), headers={**AUTH, "Content-Type": "image/jpeg"})

    assert res.status_code == 200
    body = res.json()
    assert isinstance(body["ai_probability"], float)
    assert 0.0 <= body["ai_probability"] <= 1.0
    assert body["model_version"] == "test-model"


def test_khong_kem_khoa_thi_401(client: TestClient) -> None:
    res = client.post("/detect", content=_jpeg((10, 10, 10)), headers={"Content-Type": "image/jpeg"})
    assert res.status_code == 401


def test_khoa_sai_thi_401(client: TestClient) -> None:
    res = client.post(
        "/detect",
        content=_jpeg((10, 10, 10)),
        headers={"Authorization": "Bearer sai", "Content-Type": "image/jpeg"},
    )
    assert res.status_code == 401


def test_content_type_khong_phai_anh_thi_415(client: TestClient) -> None:
    res = client.post("/detect", content=b"{}", headers={**AUTH, "Content-Type": "application/json"})
    assert res.status_code == 415


def test_byte_hong_thi_422_khong_lo_chi_tiet_noi_bo(client: TestClient) -> None:
    res = client.post("/detect", content=b"khong phai anh", headers={**AUTH, "Content-Type": "image/jpeg"})
    assert res.status_code == 422
    assert "Traceback" not in res.text


def test_body_rong_thi_400(client: TestClient) -> None:
    res = client.post("/detect", content=b"", headers={**AUTH, "Content-Type": "image/jpeg"})
    assert res.status_code == 400


def test_anh_qua_lon_thi_413() -> None:
    head = LinearHead(np.zeros(4, dtype=np.float32), 0.0, 0.5, {"version": "t"})
    small = TestClient(create_app(FakeEmbedder(), head, api_key=None, max_bytes=100))
    res = small.post("/detect", content=_jpeg((1, 2, 3), (200, 200)), headers={"Content-Type": "image/jpeg"})
    assert res.status_code == 413


def test_khong_cau_hinh_khoa_thi_khong_doi_xac_thuc() -> None:
    head = LinearHead(np.zeros(4, dtype=np.float32), 0.0, 0.5, {"version": "t"})
    open_client = TestClient(create_app(FakeEmbedder(), head, api_key=None))
    res = open_client.post("/detect", content=_jpeg((1, 2, 3)), headers={"Content-Type": "image/jpeg"})
    assert res.status_code == 200


def test_health_khong_can_khoa(client: TestClient) -> None:
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"
