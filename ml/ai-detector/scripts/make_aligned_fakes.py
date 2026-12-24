"""Sinh ảnh AI "cùng nội dung" từ ảnh thiên tai THẬT đã có sẵn (xem ai_detector/aligned.py để biết vì sao).

    python -m scripts.make_aligned_fakes --data data \
        --per-group disastervqa_medic=110,disastervqa_crisismmd=90,disastervqa_incidents1m=100

Mỗi ảnh nguồn sinh ra (theo --kinds, mặc định cả 4):
  real/aligned_ctrl/<khoá>.jpg      bản đối chiếu THẬT, đã thu nhỏ cùng cỡ với các bản AI
  fake/aligned_vae_sd/<khoá>.png    tái tạo qua VAE của Stable Diffusion 2.x (SD-Turbo dùng chung)
  fake/aligned_vae_sdxl/<khoá>.png  tái tạo qua VAE của SDXL
  fake/aligned_i2i/<khoá>.png       img2img SD-Turbo, độ mạnh 0.2/0.3/0.4 (một tí → nhiều tí, còn giữ cảnh)
Chạy lại được: bản nào đã xong thì bỏ qua, file ghi dở (0 byte) được làm lại. Cần diffusers + transformers.

Nguồn ảnh là bộ có giấy phép mở đã tải bằng scripts.fetch_public_data — KHÔNG lấy ảnh từ trang báo (bản quyền,
có người gặp nạn thật). Ảnh sinh ra thuộc dữ liệu huấn luyện, nằm trong data/ (bị .gitignore), không commit.
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

from ai_detector import aligned
from ai_detector.dataset import IMAGE_SUFFIXES

VAE_SD_REPO = ("stabilityai/sd-turbo", "vae")
VAE_SDXL_REPO = ("stabilityai/sdxl-vae", None)
I2I_REPO = "stabilityai/sd-turbo"
CTRL_JPEG_QUALITY = 90


def _parse_per_group(text: str) -> dict[str, int]:
    out: dict[str, int] = {}
    for part in text.split(","):
        name, _, count = part.strip().partition("=")
        if not name or not count.isdigit():
            raise SystemExit(f"--per-group sai định dạng ở {part!r}; cần dạng nhóm=số, ví dụ disastervqa_medic=100")
        out[name] = int(count)
    return out


def _load_vae(repo: tuple[str, str | None]):
    import torch
    from diffusers import AutoencoderKL

    name, subfolder = repo
    vae = AutoencoderKL.from_pretrained(name, subfolder=subfolder, torch_dtype=torch.float32)
    return vae.eval()


def _load_i2i_pipe(vae):
    import torch
    from diffusers import StableDiffusionImg2ImgPipeline

    pipe = StableDiffusionImg2ImgPipeline.from_pretrained(
        I2I_REPO, variant="fp16", torch_dtype=torch.float32, vae=vae, safety_checker=None,
        requires_safety_checker=False,
    )
    pipe.set_progress_bar_config(disable=True)
    return pipe


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", type=Path, default=Path("data"))
    ap.add_argument("--per-group", required=True, help="nhóm ảnh thật làm nguồn và số ảnh mỗi nhóm: a=100,b=50")
    ap.add_argument("--kinds", default=",".join(aligned.KINDS), help=f"một phần của {sorted(aligned.KINDS)}")
    ap.add_argument("--max-edge", type=int, default=512)
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--limit", type=int, default=None, help="chỉ xử lý N ảnh đầu (chạy thử/đo tốc độ)")
    ap.add_argument("--threads", type=int, default=4)
    args = ap.parse_args()

    kinds = [k.strip() for k in args.kinds.split(",") if k.strip()]
    for kind in kinds:
        aligned.output_path(args.data, kind, "x")  # kiểm tra tên loại sớm, trước khi tải mô hình

    per_group = _parse_per_group(args.per_group)
    sources: dict[str, list[Path]] = {}
    for group in per_group:
        folder = args.data / "real" / group
        if not folder.is_dir():
            raise SystemExit(f"không có thư mục {folder}")
        sources[group] = [p for p in folder.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_SUFFIXES]
    jobs = aligned.plan_jobs(sources, per_group, seed=args.seed)
    if args.limit is not None:
        jobs = jobs[: args.limit]
    todo = [(job, aligned.pending_kinds(args.data, job, kinds)) for job in jobs]
    todo = [(job, pending) for job, pending in todo if pending]
    print(f"{len(jobs)} ảnh nguồn, {len(todo)} còn việc cần làm; loại: {kinds}", flush=True)
    if not todo:
        return

    import torch

    torch.set_num_threads(args.threads)
    need = {kind for _, pending in todo for kind in pending}
    vae_sd = _load_vae(VAE_SD_REPO) if need & {"vae_sd", "i2i"} else None
    vae_sdxl = _load_vae(VAE_SDXL_REPO) if "vae_sdxl" in need else None
    pipe = _load_i2i_pipe(vae_sd) if "i2i" in need else None
    print("đã nạp mô hình", flush=True)

    manifest = args.data / "aligned_manifest.jsonl"
    spent: dict[str, float] = {}
    started = time.time()
    for n, (job, pending) in enumerate(todo, 1):
        try:
            image = aligned.prepare_source(job.src, max_edge=args.max_edge)
        except ValueError as exc:
            print(f"bỏ qua {job.src.name}: {exc}", flush=True)
            continue
        row: dict[str, object] = {"key": job.key, "source_group": job.source_group, "size": list(image.size)}
        for kind in pending:
            t0 = time.time()
            if kind == "ctrl":
                data = aligned.jpeg_bytes(image, CTRL_JPEG_QUALITY)
            elif kind == "vae_sd":
                data = aligned.png_bytes(aligned.vae_reconstruct(vae_sd, image))
            elif kind == "vae_sdxl":
                data = aligned.png_bytes(aligned.vae_reconstruct(vae_sdxl, image))
            else:
                strength = aligned.img2img_strength(job.key)
                row["i2i_strength"] = strength
                out = aligned.img2img_regenerate(pipe, image, strength=strength, seed=int(job.key[:8], 16))
                data = aligned.png_bytes(out)
            aligned.write_atomic(aligned.output_path(args.data, kind, job.key), data)
            spent[kind] = spent.get(kind, 0.0) + time.time() - t0
            row[kind] = True
        with manifest.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(row, ensure_ascii=False) + "\n")
        if n % 10 == 0 or n == len(todo):
            per = {k: round(v / max(1, n), 1) for k, v in spent.items()}
            eta = (time.time() - started) / n * (len(todo) - n) / 60
            print(f"[{n}/{len(todo)}] giây/ảnh theo loại: {per} — còn ~{eta:.0f} phút", flush=True)


if __name__ == "__main__":
    main()
