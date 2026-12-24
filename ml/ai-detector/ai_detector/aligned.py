"""Ảnh AI "cùng nội dung" với ảnh thật: cho CHÍNH ảnh thật đi qua một mô hình sinh ảnh.

Vì sao cần: ảnh AI công khai về thiên tai (lũ, cháy, sạt lở) rất ít, trong khi ảnh thiên tai THẬT thì có nhiều.
Thêm ảnh thật mà thiếu ảnh AI cùng chủ đề làm mô hình học lối tắt "cảnh cháy/lũ ⇒ ảnh thật" (đo ở README,
mục "kết quả ngược với kỳ vọng": tỉ lệ bắt ảnh cháy AI tụt từ ~57% còn ~15%). Cặp (ảnh thật, bản đã qua mô hình sinh)
có CÙNG nội dung và CÙNG kích thước, nên cái duy nhất còn lại để phân biệt là dấu vết của quá trình sinh ảnh.

Hai cách cho ảnh thật đi qua mô hình sinh (đều là ảnh do mô hình AI tạo ra pixel, KHÔNG phải ảnh thật được chỉnh
sáng/cắt/lọc màu — ảnh chỉnh sửa thường mà gắn nhãn "AI" sẽ dạy mô hình nhận ra "đã chỉnh sửa", không phải "AI"):
  * `vae_*`: mã hoá rồi giải mã bằng VAE của Stable Diffusion/SDXL (không thêm nhiễu, tái lập được). Giữ nội
    dung gần như nguyên vẹn, để lại đúng dấu vết bộ giải mã mà mọi mô hình khuếch tán ẩn đều dùng.
  * `i2i`: img2img bằng SD-Turbo với độ mạnh 0.2/0.3/0.4 — "chỉnh một tí hoặc nhiều tí": mô hình vẽ lại chi tiết
    mà vẫn giữ bố cục.
Mỗi ảnh nguồn còn sinh thêm một bản đối chứng THẬT (`ctrl`) cùng kích thước đã thu nhỏ, để "ảnh nhỏ" không trở
thành lối tắt mới.
"""

from __future__ import annotations

import hashlib
import io
import os
import random
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from PIL import Image, ImageOps, UnidentifiedImageError

from ai_detector.preprocess import MAX_INPUT_PIXELS

# loại đầu ra → (thư mục nhãn, tên nhóm, đuôi file). Tên nhóm khớp cách scan_dataset đặt "real:<nhóm>" / "fake:<nhóm>".
KINDS: dict[str, tuple[str, str, str]] = {
    "ctrl": ("real", "aligned_ctrl", ".jpg"),
    "vae_sd": ("fake", "aligned_vae_sd", ".png"),
    "vae_sdxl": ("fake", "aligned_vae_sdxl", ".png"),
    "i2i": ("fake", "aligned_i2i", ".png"),
}
# Độ mạnh chọn theo ảnh thử (5 ảnh lũ/đổ nát/bão × 0.2..0.75): ≥ 0.5 vẽ lại gần hết khung hình và XOÁ MẤT cảnh thiên
# tai (ảnh đổ nát thành đường phố thường, cảnh lũ thành tranh) — mất "cùng nội dung" thì cặp ảnh vô dụng, còn dạy
# ngược "cảnh thường ⇒ AI, cảnh thiên tai ⇒ thật". 0.2–0.4 vẫn giữ bố cục + cảnh thiên tai, chỉ vẽ lại chi tiết.
STRENGTHS = (0.2, 0.3, 0.4)
DEFAULT_STEPS = 10
DEFAULT_PROMPT = "a news photo of a natural disaster"


@dataclass(frozen=True)
class Job:
    src: Path
    source_group: str
    key: str  # sha256 nội dung ảnh nguồn (16 ký tự đầu) — tên file đầu ra, bền vững giữa các lần chạy


def fit_size(w: int, h: int, max_edge: int = 512, multiple: int = 8, min_edge: int = 64) -> tuple[int, int]:
    """Kích thước ảnh đưa vào mô hình: cạnh dài ≤ max_edge, mỗi cạnh là bội của `multiple` (VAE cần), không phóng to.

    Dùng số nguyên để 1000 → 512 không bị trôi thành 504 do số thực."""
    if w <= 0 or h <= 0:
        raise ValueError(f"kích thước ảnh không hợp lệ: {w}x{h}")
    longest = max(w, h)

    def snap(v: int) -> int:
        scaled = v if longest <= max_edge else v * max_edge // longest
        return max(min_edge, scaled // multiple * multiple)

    return snap(w), snap(h)


def _key_of(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        for block in iter(lambda: fh.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()[:16]


def plan_jobs(sources: dict[str, list[Path]], per_group: dict[str, int], seed: int = 0) -> list[Job]:
    """Chọn ảnh nguồn: mỗi nhóm lấy tối đa per_group[nhóm] ảnh, cố định theo seed. Bỏ ảnh trùng nội dung.

    Nhóm có trong `sources` nhưng không có trong `per_group` bị bỏ qua; ngược lại là lỗi gõ sai tên."""
    unknown = sorted(set(per_group) - set(sources))
    if unknown:
        raise ValueError(f"nhóm {unknown} không có trong nguồn ảnh")
    jobs: list[Job] = []
    seen: set[str] = set()
    for group in sorted(per_group):
        keyed: list[tuple[str, Path]] = []
        for path in sorted(sources[group], key=lambda p: p.name):
            key = _key_of(path)
            if key in seen:
                continue
            seen.add(key)
            keyed.append((key, path))
        chosen = random.Random(f"{seed}:{group}").sample(keyed, min(per_group[group], len(keyed)))
        jobs += [Job(path, group, key) for key, path in sorted(chosen, key=lambda kp: kp[1].name)]
    return jobs


def output_path(root: Path, kind: str, key: str) -> Path:
    if kind not in KINDS:
        raise ValueError(f"loại đầu ra {kind!r} không hợp lệ, chọn một trong {sorted(KINDS)}")
    label_dir, group, suffix = KINDS[kind]
    return root / label_dir / group / f"{key}{suffix}"


def pending_kinds(root: Path, job: Job, kinds: list[str]) -> list[str]:
    """Các loại đầu ra CHƯA xong của một ảnh nguồn. File 0 byte (lần ghi trước bị ngắt) coi như chưa xong."""
    todo: list[str] = []
    for kind in kinds:
        path = output_path(root, kind, job.key)
        if not path.is_file() or path.stat().st_size == 0:
            todo.append(kind)
    return todo


def write_atomic(path: Path, data: bytes) -> None:
    """Ghi qua file tạm rồi đổi tên: bị ngắt giữa chừng cũng không để lại file hỏng mang tên thật."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)


def img2img_strength(key: str) -> float:
    """Độ mạnh chỉnh sửa (0.2 / 0.3 / 0.4) cố định theo ảnh: vừa đa dạng, vừa tái lập được."""
    return STRENGTHS[int(key[-8:], 16) % len(STRENGTHS)]


def effective_steps(num_steps: int, strength: float) -> int:
    """Số bước khử nhiễu diffusers THỰC SỰ chạy ở img2img = int(num_steps * strength).

    0 bước nghĩa là ảnh ra y nguyên ảnh vào (không qua mô hình)."""
    steps = min(int(num_steps * strength), num_steps)
    if steps < 1:
        raise ValueError(f"num_steps={num_steps} với strength={strength} không chạy được bước nào")
    return steps


def prepare_source(path: Path, max_edge: int = 512) -> Image.Image:
    """Mở ảnh nguồn: xoay theo EXIF, đổi sang RGB, thu nhỏ về kích thước hợp lệ cho VAE."""
    try:
        with Image.open(path) as opened:
            w, h = opened.size
            if w * h > MAX_INPUT_PIXELS:
                raise ValueError("ảnh có quá nhiều điểm ảnh")
            img = ImageOps.exif_transpose(opened).convert("RGB")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise ValueError(f"không đọc được ảnh nguồn {path.name}") from exc
    size = fit_size(*img.size, max_edge=max_edge)
    return img if size == img.size else img.resize(size, Image.Resampling.LANCZOS)


def jpeg_bytes(image: Image.Image, quality: int) -> bytes:
    out = io.BytesIO()
    image.convert("RGB").save(out, "JPEG", quality=quality)
    return out.getvalue()


def png_bytes(image: Image.Image) -> bytes:
    out = io.BytesIO()
    image.convert("RGB").save(out, "PNG")
    return out.getvalue()


def vae_reconstruct(vae: Any, image: Image.Image) -> Image.Image:
    """Mã hoá rồi giải mã ảnh bằng VAE. Dùng mode() của phân phối tiềm ẩn (không lấy mẫu) nên tái lập được."""
    import numpy as np
    import torch

    factor = 2 ** (len(vae.config.block_out_channels) - 1)
    w, h = image.size
    if w % factor or h % factor:
        raise ValueError(f"kích thước {w}x{h} không phải bội của {factor}")
    arr = np.asarray(image.convert("RGB"), dtype=np.float32) / 127.5 - 1.0
    x = torch.from_numpy(arr).permute(2, 0, 1).unsqueeze(0).to(device=vae.device, dtype=vae.dtype)
    with torch.no_grad():
        latent = vae.encode(x).latent_dist.mode()
        y = vae.decode(latent).sample
    out = ((y.float().clamp(-1, 1) + 1) * 127.5).round().to(torch.uint8)[0].permute(1, 2, 0).cpu().numpy()
    return Image.fromarray(out, "RGB")


def img2img_regenerate(
    pipe: Any, image: Image.Image, strength: float, seed: int,
    prompt: str = DEFAULT_PROMPT, num_steps: int = DEFAULT_STEPS,
) -> Image.Image:
    """img2img kiểu SD-Turbo (guidance 0, vài bước). Ném lỗi nếu ảnh ra khác kích thước ảnh vào — kích thước khác
    là đúng thứ sẽ tạo lối tắt mới."""
    import torch

    effective_steps(num_steps, strength)
    generator = torch.Generator("cpu").manual_seed(seed)
    result = pipe(
        prompt=prompt, image=image, strength=strength, num_inference_steps=num_steps,
        guidance_scale=0.0, generator=generator,
    )
    out = result.images[0].convert("RGB")
    if out.size != image.size:
        raise ValueError(f"pipeline trả kích thước {out.size} khác ảnh vào {image.size}")
    return out
