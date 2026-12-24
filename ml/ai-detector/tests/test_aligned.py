"""Ảnh AI "cùng nội dung" với ảnh thật (tái tạo bằng bộ mã hoá VAE / img2img).

Mục đích: ảnh AI công khai về thiên tai rất ít nên mô hình học lối tắt "cảnh cháy/lũ ⇒ ảnh thật".
Cho CHÍNH ảnh thật đi qua mô hình sinh ảnh thì nội dung giữ nguyên, chỉ còn dấu vết sinh ảnh để phân biệt.
"""

from __future__ import annotations

import hashlib
import io
import zlib
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from ai_detector import aligned


def _jpeg(path: Path, size: tuple[int, int] = (40, 30), color: tuple[int, int, int] = (200, 30, 30)) -> Path:
    Image.new("RGB", size, color).save(path, "JPEG")
    return path


# ---------- fit_size ----------


@pytest.mark.parametrize(
    ("w", "h", "expected"),
    [
        (1024, 768, (512, 384)),
        (4000, 3000, (512, 384)),
        (768, 1024, (384, 512)),
        (300, 200, (296, 200)),  # ảnh nhỏ: không phóng to, chỉ cắt xuống bội của 8
        (512, 512, (512, 512)),
        (50, 40, (64, 64)),  # tối thiểu 64 để VAE không hỏng
    ],
)
def test_fit_size_giu_ti_le_va_boi_so_cua_8(w: int, h: int, expected: tuple[int, int]) -> None:
    assert aligned.fit_size(w, h) == expected


def test_fit_size_khong_bao_gio_vuot_canh_toi_da_va_ti_le_lech_it() -> None:
    for w, h in [(1000, 333), (1767, 1177), (1280, 720), (3000, 1000)]:
        nw, nh = aligned.fit_size(w, h, max_edge=512)
        assert max(nw, nh) <= 512 and nw % 8 == 0 and nh % 8 == 0
        assert abs((nw / nh) / (w / h) - 1) < 0.06


@pytest.mark.parametrize("bad", [(0, 10), (10, 0), (-5, 10)])
def test_fit_size_tu_choi_kich_thuoc_vo_ly(bad: tuple[int, int]) -> None:
    with pytest.raises(ValueError):
        aligned.fit_size(*bad)


# ---------- plan_jobs ----------


def _make_group(tmp_path: Path, name: str, n: int) -> list[Path]:
    d = tmp_path / name
    d.mkdir()
    # ảnh nhiễu theo (tên nhóm, số thứ tự): màu trơn khác nhau 1 đơn vị vẫn nén JPEG ra cùng byte → bị plan_jobs
    # coi là ảnh trùng (đúng hành vi mong muốn, nhưng làm hỏng giả định của fixture)
    files = []
    for i in range(n):
        rng = np.random.default_rng(zlib.crc32(f"{name}:{i}".encode()))
        arr = rng.integers(0, 255, (30, 40, 3), dtype=np.uint8)
        path = d / f"{i:03d}.jpg"
        Image.fromarray(arr).save(path, "JPEG")
        files.append(path)
    return files


def test_plan_jobs_xac_dinh_va_dung_so_luong(tmp_path: Path) -> None:
    a = _make_group(tmp_path, "a", 10)
    b = _make_group(tmp_path, "b", 4)
    jobs = aligned.plan_jobs({"a": a, "b": b}, {"a": 3, "b": 10}, seed=7)
    assert [j.source_group for j in jobs].count("a") == 3
    assert [j.source_group for j in jobs].count("b") == 4  # ít hơn yêu cầu → lấy hết
    assert jobs == aligned.plan_jobs({"a": a, "b": b}, {"a": 3, "b": 10}, seed=7)
    other = aligned.plan_jobs({"a": a, "b": b}, {"a": 3, "b": 10}, seed=8)
    assert {j.key for j in jobs if j.source_group == "a"} != {j.key for j in other if j.source_group == "a"}


def test_plan_jobs_khoa_la_bam_noi_dung_va_bo_anh_trung(tmp_path: Path) -> None:
    files = _make_group(tmp_path, "a", 2)
    dup = tmp_path / "a" / "copy.jpg"
    dup.write_bytes(files[0].read_bytes())
    jobs = aligned.plan_jobs({"a": [*files, dup]}, {"a": 10}, seed=0)
    assert len(jobs) == 2
    assert files[0].read_bytes() and hashlib.sha256(files[0].read_bytes()).hexdigest()[:16] in {j.key for j in jobs}


def test_plan_jobs_bao_loi_khi_go_sai_ten_nhom(tmp_path: Path) -> None:
    files = _make_group(tmp_path, "a", 2)
    with pytest.raises(ValueError, match="không có"):
        aligned.plan_jobs({"a": files}, {"a": 1, "typo": 5})


# ---------- đường dẫn đầu ra / chạy lại được ----------


def test_output_path_bo_cuc_de_scan_dataset_nhan_ra_nhom(tmp_path: Path) -> None:
    assert aligned.output_path(tmp_path, "ctrl", "abc") == tmp_path / "real" / "aligned_ctrl" / "abc.jpg"
    assert aligned.output_path(tmp_path, "vae_sd", "abc") == tmp_path / "fake" / "aligned_vae_sd" / "abc.png"
    assert aligned.output_path(tmp_path, "i2i", "abc") == tmp_path / "fake" / "aligned_i2i" / "abc.png"
    with pytest.raises(ValueError):
        aligned.output_path(tmp_path, "khong_co", "abc")


def test_pending_kinds_bo_qua_file_da_xong_nhung_lam_lai_file_rong(tmp_path: Path) -> None:
    job = aligned.Job(src=tmp_path / "x.jpg", source_group="a", key="k1")
    assert aligned.pending_kinds(tmp_path, job, ["ctrl", "vae_sd"]) == ["ctrl", "vae_sd"]
    aligned.write_atomic(aligned.output_path(tmp_path, "ctrl", "k1"), b"du lieu")
    assert aligned.pending_kinds(tmp_path, job, ["ctrl", "vae_sd"]) == ["vae_sd"]
    # file 0 byte = lần ghi trước bị ngắt giữa chừng → phải làm lại
    aligned.output_path(tmp_path, "vae_sd", "k1").parent.mkdir(parents=True)
    aligned.output_path(tmp_path, "vae_sd", "k1").write_bytes(b"")
    assert aligned.pending_kinds(tmp_path, job, ["ctrl", "vae_sd"]) == ["vae_sd"]


def test_write_atomic_khong_de_lai_file_tam(tmp_path: Path) -> None:
    target = tmp_path / "sub" / "f.png"
    aligned.write_atomic(target, b"abc")
    assert target.read_bytes() == b"abc"
    assert [p.name for p in target.parent.iterdir()] == ["f.png"]


# ---------- độ mạnh img2img ----------


def test_img2img_strength_co_dinh_theo_khoa_va_du_ca_ba_muc() -> None:
    keys = [hashlib.sha256(str(i).encode()).hexdigest()[:16] for i in range(300)]
    values = [aligned.img2img_strength(k) for k in keys]
    assert values == [aligned.img2img_strength(k) for k in keys]
    assert set(values) == {0.2, 0.3, 0.4}  # đo bằng mắt: > 0.4 xoá mất cảnh thiên tai, không còn cùng nội dung


def test_effective_steps_khop_cach_diffusers_cat_buoc() -> None:
    assert aligned.effective_steps(10, 0.2) == 2
    assert aligned.effective_steps(10, 0.3) == 3
    assert aligned.effective_steps(10, 0.4) == 4
    with pytest.raises(ValueError, match="bước"):
        aligned.effective_steps(2, 0.3)  # int(0.6) = 0 → diffusers không chạy bước nào


# ---------- đọc ảnh nguồn ----------


def test_prepare_source_xoay_theo_exif_doi_sang_rgb_va_thu_nho(tmp_path: Path) -> None:
    img = Image.new("RGB", (1200, 600), (10, 200, 10))
    exif = Image.Exif()
    exif[0x0112] = 6  # xoay 90° khi hiển thị → ảnh thật là 600 x 1200
    path = tmp_path / "rot.jpg"
    img.save(path, "JPEG", exif=exif)
    out = aligned.prepare_source(path, max_edge=512)
    assert out.mode == "RGB"
    assert out.size == aligned.fit_size(600, 1200, max_edge=512)
    assert out.size[1] > out.size[0]


def test_prepare_source_doi_png_trong_suot_sang_rgb(tmp_path: Path) -> None:
    path = tmp_path / "a.png"
    Image.new("RGBA", (100, 80), (255, 0, 0, 40)).save(path)
    assert aligned.prepare_source(path, max_edge=512).mode == "RGB"


def test_prepare_source_tu_choi_anh_qua_lon_hoac_hong(tmp_path: Path) -> None:
    junk = tmp_path / "junk.jpg"
    junk.write_bytes(b"khong phai anh")
    with pytest.raises(ValueError):
        aligned.prepare_source(junk, max_edge=512)


# ---------- tái tạo qua VAE ----------


def _tiny_vae():
    diffusers = pytest.importorskip("diffusers")
    import torch

    torch.manual_seed(0)
    return diffusers.AutoencoderKL(
        in_channels=3, out_channels=3, latent_channels=4, block_out_channels=(32, 64),
        down_block_types=("DownEncoderBlock2D", "DownEncoderBlock2D"),
        up_block_types=("UpDecoderBlock2D", "UpDecoderBlock2D"),
        layers_per_block=1, norm_num_groups=8,
    ).eval()


def test_vae_reconstruct_giu_kich_thuoc_va_khong_ngau_nhien() -> None:
    vae = _tiny_vae()
    rng = np.random.default_rng(0)
    img = Image.fromarray(rng.integers(0, 255, (64, 96, 3), dtype=np.uint8))
    a = aligned.vae_reconstruct(vae, img)
    b = aligned.vae_reconstruct(vae, img)
    assert a.size == img.size and a.mode == "RGB"
    assert np.array_equal(np.asarray(a), np.asarray(b))  # dùng mode(), không lấy mẫu → tái lập được
    assert not np.array_equal(np.asarray(a), np.asarray(img))  # thực sự đã đi qua mô hình


def test_vae_reconstruct_tu_choi_kich_thuoc_khong_chia_het() -> None:
    vae = _tiny_vae()  # hệ số thu nhỏ 2
    with pytest.raises(ValueError, match="bội"):
        aligned.vae_reconstruct(vae, Image.new("RGB", (65, 64)))


# ---------- img2img ----------


class _FakePipe:
    def __init__(self, out_size: tuple[int, int] | None = None) -> None:
        self.calls: list[dict] = []
        self._out_size = out_size

    def __call__(self, **kwargs):
        self.calls.append(kwargs)
        size = self._out_size or kwargs["image"].size

        class _Out:
            images = [Image.new("RGB", size, (1, 2, 3))]

        return _Out()


def test_img2img_goi_pipeline_dung_tham_so_cua_sd_turbo() -> None:
    pipe = _FakePipe()
    src = Image.new("RGB", (64, 48))
    out = aligned.img2img_regenerate(pipe, src, strength=0.3, seed=3)
    call = pipe.calls[0]
    assert call["guidance_scale"] == 0.0  # SD-Turbo không dùng CFG
    assert call["num_inference_steps"] == 10 and call["strength"] == 0.3
    # câu lệnh nhắc đúng chủ đề thiên tai: câu lệnh chung chung ("a photo") làm cảnh lũ/đổ nát biến thành cảnh thường
    assert call["prompt"] == aligned.DEFAULT_PROMPT and "disaster" in aligned.DEFAULT_PROMPT
    assert call["image"] is src
    assert out.size == src.size and out.mode == "RGB"


def test_img2img_tu_choi_khi_pipeline_tra_kich_thuoc_khac() -> None:
    with pytest.raises(ValueError, match="kích thước"):
        aligned.img2img_regenerate(_FakePipe(out_size=(32, 32)), Image.new("RGB", (64, 48)), strength=0.5, seed=0)


def test_img2img_tu_choi_do_manh_khong_chay_duoc_buoc_nao() -> None:
    with pytest.raises(ValueError, match="bước"):
        aligned.img2img_regenerate(_FakePipe(), Image.new("RGB", (64, 48)), strength=0.05, seed=0)


def test_jpeg_bytes_la_jpeg_hop_le() -> None:
    data = aligned.jpeg_bytes(Image.new("RGB", (32, 32), (9, 9, 9)), quality=90)
    with Image.open(io.BytesIO(data)) as im:
        assert im.format == "JPEG" and im.size == (32, 32)
