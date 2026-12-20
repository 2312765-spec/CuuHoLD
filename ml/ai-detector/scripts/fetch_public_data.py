"""Tải bộ ảnh công khai từ Hugging Face và xếp vào đúng bố cục data/real/<nguồn>, data/fake/<bộ sinh>.

    python -m scripts.fetch_public_data --out data

Nguồn dữ liệu và giấy phép (ĐỌC TRƯỚC KHI DÙNG VÀO MỤC ĐÍCH KHÁC ĐỒ ÁN):

  * TheKernel01/Tiny-GenImage  — CC BY-NC-SA 4.0 (phi thương mại). Bản thu nhỏ của GenImage (Zhu và
    cộng sự, NeurIPS 2023): ảnh thật từ ImageNet + ảnh AI của ADM, BigGAN, GLIDE, Midjourney,
    Stable Diffusion 1.4/1.5, VQDM, Wukong, mỗi ảnh ghi rõ bộ sinh.
  * detection-datasets/coco    — ảnh đời thường (Flickr) của COCO 2017; điều khoản COCO cho phép nghiên cứu,
    từng ảnh còn mang giấy phép Creative Commons riêng của tác giả. Làm nguồn ảnh THẬT thứ hai.
  * dpdl-benchmark/Places365-Validation — ảnh cảnh (núi, rừng, sông, bờ biển, đường phố…) của Places365 (Zhou
    và cộng sự, MIT CSAIL); bản sao không ghi giấy phép, gốc chỉ cho phép dùng học thuật/nghiên cứu. Làm nguồn
    ảnh THẬT thứ ba, đa dạng cảnh ngoài trời gần với ảnh hiện trường hơn ImageNet/COCO.
  * takara-ai/FloodNet_2021-Track_2_Dataset_HF — CC BY-SA 4.0. Ảnh UAV chụp sau lũ: ảnh thật thuộc miền
    thiên tai, dùng để đo xem mô hình có báo động nhầm lên ảnh lũ thật không.

  * ANWERFATEHY/768px-AI-generated-images — Apache-2.0. Ảnh 768 px do các bộ sinh ảnh ĐỜI MỚI tạo (SDXL-Turbo,
    SDXL, SD 1.5, FLUX.1/2, Z-Image-Turbo…). GenImage chỉ có bộ sinh 2022–2023 nên cần nguồn này để đo xem
    mô hình có bắt được ảnh của bộ sinh mới không. Nội dung chủ yếu là cảnh mộng mơ (cung điện, vườn, phòng
    đá quý), KHÔNG phải ảnh thiên tai — nó phục vụ đo độ tổng quát hoá theo bộ sinh, không phục vụ miền nội dung.

Dữ liệu chỉ để huấn luyện/đánh giá cục bộ, KHÔNG phân phối lại; thư mục data/ bị .gitignore. Mô hình huấn
luyện trên dữ liệu phi thương mại nên cũng chỉ nên dùng cho mục đích phi thương mại.

Dùng HTTP thường (không giao thức xet) để chỉ cần các host Hugging Face đã được mở: đặt
HF_HUB_DISABLE_XET=1 trước khi chạy nếu môi trường chặn cas-server.xethub.hf.co.
"""

from __future__ import annotations

import argparse
import json
import time
import urllib.error
import urllib.request
from collections import Counter
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pyarrow.parquet as pq
from huggingface_hub import hf_hub_download

from ai_detector.dataset import save_image_bytes

GENIMAGE_REPO = "TheKernel01/Tiny-GenImage"
GENIMAGE_GENERATORS = {  # theo class_label của bộ dữ liệu
    0: "real", 1: "adm", 2: "biggan", 3: "glide", 4: "midjourney", 5: "sd14", 6: "sd15", 7: "vqdm", 8: "wukong",
}
COCO_REPO = "detection-datasets/coco"
COCO_SHARD = "data/train-00000-of-00040-67e35002d152155c.parquet"
FLOODNET_REPO = "takara-ai/FloodNet_2021-Track_2_Dataset_HF"
PLACES_REPO = "dpdl-benchmark/Places365-Validation"
PLACES_SHARD = "data/val-00000-of-00005.parquet"
MODERN_REPO = "ANWERFATEHY/768px-AI-generated-images"
MODERN_GENERATORS = {  # thư mục trong kho -> tên nhóm dùng làm nhãn bộ sinh ảnh
    "sdxl-turbo": "sdxl_turbo",
    "Z-Image-Turbo": "z_image_turbo",
    "FLUX.2-klein-4B": "flux2_klein",
    "stable-diffusion-v1-5": "sd15_modern",
    "flux-3-image-klein": "flux3_klein",
    "stable-diffusion-xl-base-1.0": "sdxl_base",
    "FLUX.1-schnell": "flux1_schnell",
}
_IMAGE_SUFFIXES = (".png", ".jpg", ".jpeg", ".webp")


def pick_evenly(names: list[str], k: int) -> list[str]:
    """Lấy tối đa k phần tử rải đều khắp danh sách đã sắp xếp (kết quả không phụ thuộc thứ tự đầu vào)."""
    ordered = sorted(names)
    if k <= 0 or not ordered:
        return []
    if len(ordered) <= k:
        return ordered
    return [ordered[i * len(ordered) // k] for i in range(k)]


def with_retries(fetch: Callable[[bool], bytes], attempts: int = 3) -> bytes | None:
    """Gọi fetch(force) tối đa `attempts` lần; từ lần hai ép tải lại (tệp cache có thể đã hỏng giữa chừng).
    Hết lượt thì trả None để bỏ qua đúng ảnh đó thay vì làm hỏng cả đợt tải."""
    for attempt in range(attempts):
        try:
            return fetch(attempt > 0)
        except OSError:
            time.sleep(2 * attempt)
    return None


def group_modern_files(files: list[str]) -> dict[str, list[str]]:
    """Nhóm tên tệp của kho theo bộ sinh ảnh đã duyệt; bỏ tệp lời nhắc (.txt), mã nguồn và thư mục lạ."""
    groups: dict[str, list[str]] = {}
    for name in files:
        folder, sep, _ = name.partition("/")
        if not sep or folder not in MODERN_GENERATORS or not name.lower().endswith(_IMAGE_SUFFIXES):
            continue
        groups.setdefault(MODERN_GENERATORS[folder], []).append(name)
    return {group: names for group, names in groups.items() if names}


def fetch_genimage(out: Path, shards: int) -> Counter:
    counts: Counter = Counter()
    for i in range(shards):
        path = hf_hub_download(
            GENIMAGE_REPO, f"data/validation-{i:05d}-of-00004.parquet", repo_type="dataset"
        )
        for batch in pq.ParquetFile(path).iter_batches(batch_size=64, columns=["image", "generator"]):
            images = batch.column("image").to_pylist()
            for image, gen in zip(images, batch.column("generator").to_pylist(), strict=True):
                name = GENIMAGE_GENERATORS[gen]
                target = out / ("real/imagenet" if name == "real" else f"fake/{name}")
                if save_image_bytes(image["bytes"], target) is not None:
                    counts[f"{target.parent.name}:{target.name}"] += 1
    return counts


def fetch_coco(out: Path, limit: int) -> Counter:
    path = hf_hub_download(COCO_REPO, COCO_SHARD, repo_type="dataset")
    counts: Counter = Counter()
    for batch in pq.ParquetFile(path).iter_batches(batch_size=64, columns=["image"]):
        for image in batch.column("image").to_pylist():
            if counts["real:coco"] >= limit:
                return counts
            if save_image_bytes(image["bytes"], out / "real/coco") is not None:
                counts["real:coco"] += 1
    return counts


def fetch_places(out: Path, limit: int) -> Counter:
    path = hf_hub_download(PLACES_REPO, PLACES_SHARD, repo_type="dataset")
    pf = pq.ParquetFile(path)
    stride = max(1, pf.metadata.num_rows // limit)  # lấy đều khắp phân mảnh để đủ nhiều loại cảnh
    counts: Counter = Counter()
    row = 0
    for batch in pf.iter_batches(batch_size=64, columns=["image"]):
        for image in batch.column("image").to_pylist():
            if row % stride == 0 and counts["real:places365"] < limit:
                if save_image_bytes(image["bytes"], out / "real/places365") is not None:
                    counts["real:places365"] += 1
            row += 1
    return counts


def _get_json(url: str, retries: int = 5) -> dict:
    """GET JSON, chờ rồi thử lại khi bị giới hạn tần suất (429) — API Hugging Face giới hạn khách chưa đăng nhập."""
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(url, timeout=30) as r:
                return json.load(r)
        except urllib.error.HTTPError as exc:
            if exc.code != 429 or attempt == retries - 1:
                raise
            time.sleep(15 * (attempt + 1))
    raise RuntimeError("không tới được")


def fetch_floodnet(out: Path, limit: int) -> Counter:
    files = sorted(
        s["rfilename"]
        for s in _get_json(f"https://huggingface.co/api/datasets/{FLOODNET_REPO}")["siblings"]
        if s["rfilename"].lower().endswith((".jpg", ".jpeg"))
    )
    stride = max(1, len(files) // limit)  # lấy đều khắp bộ thay vì chỉ lấy đầu danh sách
    counts: Counter = Counter()
    for name in files[::stride][:limit]:
        path = hf_hub_download(FLOODNET_REPO, name, repo_type="dataset")
        if save_image_bytes(Path(path).read_bytes(), out / "real/floodnet_uav") is not None:
            counts["real:floodnet_uav"] += 1
    return counts


def fetch_modern_generators(out: Path, per_generator: int) -> Counter:
    files = [s["rfilename"] for s in _get_json(f"https://huggingface.co/api/datasets/{MODERN_REPO}")["siblings"]]
    counts: Counter = Counter()

    def download(name: str) -> bytes | None:
        def once(force: bool) -> bytes:
            path = hf_hub_download(MODERN_REPO, name, repo_type="dataset", force_download=force)
            return Path(path).read_bytes()

        return with_retries(once)

    with ThreadPoolExecutor(max_workers=6) as pool:
        for group, names in sorted(group_modern_files(files).items()):
            for data in pool.map(download, pick_evenly(names, per_generator)):
                if data is None:
                    counts[f"bỏ qua (tải lỗi):{group}"] += 1
                elif save_image_bytes(data, out / f"fake/{group}") is not None:
                    counts[f"fake:{group}"] += 1
    return counts


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", type=Path, default=Path("data"))
    ap.add_argument("--genimage-shards", type=int, default=4, choices=range(1, 5), help="mỗi phân mảnh ~430 MB")
    ap.add_argument("--coco-images", type=int, default=1500)
    ap.add_argument("--floodnet-images", type=int, default=400)
    ap.add_argument("--places-images", type=int, default=2000)
    ap.add_argument("--modern-per-generator", type=int, default=120, help="mỗi ảnh ~1,2 MB; 0 = bỏ qua nguồn này")
    args = ap.parse_args()

    total: Counter = Counter()
    total += fetch_genimage(args.out, args.genimage_shards)
    total += fetch_coco(args.out, args.coco_images)
    total += fetch_floodnet(args.out, args.floodnet_images)
    total += fetch_places(args.out, args.places_images)
    if args.modern_per_generator > 0:
        total += fetch_modern_generators(args.out, args.modern_per_generator)
    for group, n in sorted(total.items()):
        print(f"{group:28s} {n}")


if __name__ == "__main__":
    main()
