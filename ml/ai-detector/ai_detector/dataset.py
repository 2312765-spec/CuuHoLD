"""Quét thư mục dữ liệu và trích đặc trưng.

Bố cục thư mục (tên thư mục con = tên nguồn/bộ sinh ảnh, dùng để chia nhóm khi đánh giá):

    data/real/<nguồn ảnh thật>/...      ví dụ real/anh_hien_truong, real/unsplash
    data/fake/<bộ sinh ảnh AI>/...      ví dụ fake/sdxl, fake/midjourney, fake/dalle3

Quy tắc làm sạch (mỗi quy tắc chặn một kiểu "gian lận" làm số liệu đẹp giả):
  * cùng nội dung xuất hiện nhiều lần → giữ một;
  * cùng nội dung mang hai nhãn trái ngược → bỏ cả hai (nhãn nhiễu);
  * không đi theo liên kết tượng trưng (symlink) để không đọc file ngoài thư mục dữ liệu.
"""

from __future__ import annotations

import hashlib
import io
import random
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Protocol

import numpy as np
from PIL import Image

from ai_detector.preprocess import ImageRejected, jpeg_history, normalize_like_app, quality_for

IMAGE_SUFFIXES = frozenset({".jpg", ".jpeg", ".png", ".webp"})
MAX_FILE_BYTES = 50 * 1024 * 1024
_LABEL_DIRS = (("real", 0), ("fake", 1))


@dataclass(frozen=True)
class Sample:
    path: Path
    label: int  # 0 = ảnh thật, 1 = ảnh do AI tạo
    group: str  # "real:<nguồn>" hoặc "fake:<bộ sinh ảnh>"
    sha256: str


@dataclass
class Features:
    x: np.ndarray  # (n, d) đã chuẩn hoá L2
    y: np.ndarray  # (n,) 0/1
    group: np.ndarray  # (n,) chuỗi
    sha: np.ndarray  # (n,) chuỗi
    size_meta: np.ndarray  # (n, 3): rộng, cao, số byte SAU chuẩn hoá — để kiểm tra "lối tắt"
    skipped: list[str] = field(default_factory=list)
    # Bộ trọng số CLIP đã dùng để trích đặc trưng. Phải đi kèm file đặc trưng: đặc trưng của hai
    # bộ trọng số khác nhau không so sánh được dù cùng số chiều.
    backbone: str = ""
    pretrained: str = ""
    crop_mode: str = "resize"
    feature_set: str = "final"
    fake_jpeg_prepass: bool = False


class Embedder(Protocol):
    dim: int

    def embed(self, images: list[Image.Image]) -> np.ndarray: ...


def save_image_bytes(data: bytes, out_dir: Path) -> Path | None:
    """Ghi NGUYÊN byte gốc của ảnh (không nén lại) vào out_dir, đặt tên theo nội dung.

    Không nén lại là cố ý: ảnh thật vốn là JPEG còn ảnh AI vốn là PNG — dấu vết gốc đó phải còn
    nguyên để bước chuẩn hoá của pipeline xử lý đồng đều cả hai. Trả None nếu không phải ảnh."""
    try:
        with Image.open(io.BytesIO(data)) as img:
            fmt = (img.format or "").lower()
    except (OSError, ValueError):
        return None
    suffix = {"jpeg": ".jpg", "png": ".png", "webp": ".webp"}.get(fmt)
    if suffix is None:
        return None
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / f"{hashlib.sha256(data).hexdigest()[:20]}{suffix}"
    if not path.exists():
        path.write_bytes(data)
    return path


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        for block in iter(lambda: fh.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def _iter_files(root: Path):
    for label_dir, label in _LABEL_DIRS:
        base = root / label_dir
        if not base.is_dir():
            continue
        for source in sorted(base.iterdir()):
            if source.is_symlink() or not source.is_dir():
                continue
            for path in sorted(source.rglob("*")):
                if path.is_symlink() or not path.is_file():
                    continue
                if path.suffix.lower() not in IMAGE_SUFFIXES or path.stat().st_size > MAX_FILE_BYTES:
                    continue
                yield path, label, f"{label_dir}:{source.name}"


def scan_dataset(root: Path, max_per_group: int | None = None, seed: int = 0) -> list[Sample]:
    found = [Sample(p, label, group, _sha256(p)) for p, label, group in _iter_files(root)]

    by_sha: dict[str, list[Sample]] = defaultdict(list)
    for sample in found:
        by_sha[sample.sha256].append(sample)
    unique: list[Sample] = []
    for same in by_sha.values():
        if len({s.label for s in same}) > 1:
            continue  # nhãn xung đột: không biết thật hay giả
        unique.append(same[0])

    if max_per_group is not None:
        rng = random.Random(seed)
        grouped: dict[str, list[Sample]] = defaultdict(list)
        for sample in sorted(unique, key=lambda s: s.sha256):  # thứ tự cố định rồi mới bốc ngẫu nhiên
            grouped[sample.group].append(sample)
        unique = [s for items in grouped.values() for s in rng.sample(items, min(max_per_group, len(items)))]

    return sorted(unique, key=lambda s: str(s.path))


def extract_features(
    samples: list[Sample],
    embedder: Embedder,
    batch_size: int = 32,
    backbone: str = "",
    pretrained: str = "",
    crop_mode: str = "resize",
    feature_set: str = "final",
    fake_jpeg_prepass: bool = False,
) -> Features:
    xs: list[np.ndarray] = []
    kept: list[Sample] = []
    meta: list[tuple[int, int, int]] = []
    skipped: list[str] = []

    for start in range(0, len(samples), batch_size):
        images: list[Image.Image] = []
        batch_kept: list[Sample] = []
        for sample in samples[start : start + batch_size]:
            try:
                raw = sample.path.read_bytes()
                if fake_jpeg_prepass and sample.label == 1:
                    raw = jpeg_history(raw, quality_for(sample.sha256))
                normalized = normalize_like_app(raw)
                image = Image.open(io.BytesIO(normalized))
                image.load()
            except (ImageRejected, OSError):
                skipped.append(str(sample.path))  # một file hỏng không được làm hỏng cả lô
                continue
            images.append(image)
            batch_kept.append(sample)
            meta.append((image.width, image.height, len(normalized)))
        if images:
            xs.append(embedder.embed(images))
            kept.extend(batch_kept)

    if not kept:
        return Features(
            x=np.zeros((0, embedder.dim), dtype=np.float32),
            y=np.zeros(0, dtype=np.int64),
            group=np.array([], dtype=str),
            sha=np.array([], dtype=str),
            size_meta=np.zeros((0, 3), dtype=np.int64),
            skipped=skipped,
            backbone=backbone,
            pretrained=pretrained,
            crop_mode=crop_mode,
            feature_set=feature_set,
            fake_jpeg_prepass=fake_jpeg_prepass,
        )
    return Features(
        x=np.vstack(xs).astype(np.float32),
        y=np.array([s.label for s in kept], dtype=np.int64),
        group=np.array([s.group for s in kept], dtype=str),
        sha=np.array([s.sha256 for s in kept], dtype=str),
        size_meta=np.array(meta, dtype=np.int64),
        skipped=skipped,
        backbone=backbone,
        pretrained=pretrained,
        crop_mode=crop_mode,
        feature_set=feature_set,
        fake_jpeg_prepass=fake_jpeg_prepass,
    )


def save_features(features: Features, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(
        path,
        x=features.x,
        y=features.y,
        group=features.group,
        sha=features.sha,
        size_meta=features.size_meta,
        skipped=np.array(features.skipped, dtype=str),
        backbone=np.array(features.backbone, dtype=str),
        pretrained=np.array(features.pretrained, dtype=str),
        crop_mode=np.array(features.crop_mode, dtype=str),
        feature_set=np.array(features.feature_set, dtype=str),
        fake_jpeg_prepass=np.array(features.fake_jpeg_prepass),
    )


_MERGE_CONFIG_FIELDS = ("backbone", "pretrained", "crop_mode", "feature_set", "fake_jpeg_prepass")


def merge_features(a: Features, b: Features) -> Features:
    """Gộp hai tệp đặc trưng thành một (để chỉ trích đặc trưng cho phần dữ liệu mới thay vì làm lại tất cả).

    Chỉ hợp lệ khi cùng cấu hình CLIP/tiền xử lý — đặc trưng khác cấu hình không so sánh được dù cùng số chiều.
    Ảnh trùng (cùng sha256) chỉ giữ bản đầu; ảnh cùng sha nhưng khác nhãn bị bỏ cả hai (không biết thật hay giả),
    đúng như `scan_dataset` đối xử với ảnh nhãn xung đột trong cùng một tệp."""
    for name in _MERGE_CONFIG_FIELDS:
        if getattr(a, name) != getattr(b, name):
            raise ValueError(f"Hai tệp đặc trưng khác {name}: {getattr(a, name)!r} ≠ {getattr(b, name)!r}")
    if a.x.shape[1] != b.x.shape[1]:
        raise ValueError(f"Hai tệp đặc trưng khác số chiều: {a.x.shape[1]} ≠ {b.x.shape[1]}")

    sha = np.concatenate([a.sha, b.sha])
    y = np.concatenate([a.y, b.y])
    labels_by_sha: dict[str, set[int]] = defaultdict(set)
    for digest, label in zip(sha.tolist(), y.tolist(), strict=True):
        labels_by_sha[digest].add(label)
    seen: set[str] = set()
    keep: list[int] = []
    for i, digest in enumerate(sha.tolist()):
        if len(labels_by_sha[digest]) > 1 or digest in seen:
            continue
        seen.add(digest)
        keep.append(i)
    idx = np.array(keep, dtype=np.int64)
    return Features(
        x=np.concatenate([a.x, b.x])[idx],
        y=y[idx],
        group=np.concatenate([a.group, b.group])[idx],
        sha=sha[idx],
        size_meta=np.concatenate([a.size_meta, b.size_meta])[idx],
        skipped=[*a.skipped, *b.skipped],
        backbone=a.backbone,
        pretrained=a.pretrained,
        crop_mode=a.crop_mode,
        feature_set=a.feature_set,
        fake_jpeg_prepass=a.fake_jpeg_prepass,
    )


def load_features(path: Path) -> Features:
    with np.load(path, allow_pickle=False) as data:  # cấm pickle: file do người khác gửi cũng an toàn
        return Features(
            x=data["x"],
            y=data["y"],
            group=data["group"],
            sha=data["sha"],
            size_meta=data["size_meta"],
            skipped=[str(s) for s in data["skipped"]],
            backbone=str(data["backbone"]) if "backbone" in data.files else "",
            pretrained=str(data["pretrained"]) if "pretrained" in data.files else "",
            crop_mode=str(data["crop_mode"]) if "crop_mode" in data.files else "resize",
            feature_set=str(data["feature_set"]) if "feature_set" in data.files else "final",
            fake_jpeg_prepass=bool(data["fake_jpeg_prepass"]) if "fake_jpeg_prepass" in data.files else False,
        )
