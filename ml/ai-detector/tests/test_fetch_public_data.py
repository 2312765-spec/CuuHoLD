"""Phần thuần của script tải dữ liệu (không chạm mạng): chọn mẫu đều và nhóm tệp theo bộ sinh ảnh."""

from scripts.fetch_public_data import group_modern_files, pick_evenly


def test_pick_evenly_lay_deu_khap_danh_sach() -> None:
    names = [f"{i:03d}.png" for i in range(100)]
    picked = pick_evenly(names, 10)
    assert len(picked) == 10
    assert picked[0] == "000.png"
    assert picked[-1] >= "090.png"  # không chỉ lấy dồn ở đầu danh sách
    assert picked == sorted(picked)


def test_pick_evenly_khong_lay_qua_so_co() -> None:
    assert pick_evenly(["a.png", "b.png"], 10) == ["a.png", "b.png"]
    assert pick_evenly([], 5) == []


def test_pick_evenly_khong_phu_thuoc_thu_tu_dau_vao() -> None:
    names = [f"{i:03d}.png" for i in range(50)]
    assert pick_evenly(list(reversed(names)), 5) == pick_evenly(names, 5)


def test_group_modern_files_chi_giu_anh_theo_thu_muc_bo_sinh() -> None:
    files = [
        "README.md",
        "sdxl-turbo.txt",
        "sdxl-turbo/aaa.png",
        "sdxl-turbo/aaa.txt",  # lời nhắc đi kèm, không phải ảnh
        "FLUX.2-klein-4B/bbb.png",
        "FLUX.2-klein-4B/ccc.PNG",
        "lạ/ddd.png",  # thư mục không nằm trong danh sách đã duyệt
    ]
    groups = group_modern_files(files)
    assert groups == {
        "sdxl_turbo": ["sdxl-turbo/aaa.png"],
        "flux2_klein": ["FLUX.2-klein-4B/bbb.png", "FLUX.2-klein-4B/ccc.PNG"],
    }


def test_with_retries_thu_lai_roi_thanh_cong() -> None:
    from scripts.fetch_public_data import with_retries

    calls = {"n": 0}

    def flaky(force: bool) -> bytes:
        calls["n"] += 1
        if calls["n"] < 3:
            raise OSError("mạng chập chờn")
        assert force  # từ lần thử lại thứ hai trở đi phải ép tải lại, tránh dùng tệp cache hỏng
        return b"ok"

    assert with_retries(flaky, attempts=3) == b"ok"
    assert calls["n"] == 3


def test_with_retries_het_luot_thi_bo_qua_chu_khong_nem_loi() -> None:
    from scripts.fetch_public_data import with_retries

    def always_fail(force: bool) -> bytes:
        raise OSError("hỏng")

    assert with_retries(always_fail, attempts=2) is None
