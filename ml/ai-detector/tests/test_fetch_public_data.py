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


# ---- Ảnh thiên tai THẬT (lũ, cháy, sạt lở) ----------------------------------------------------------------------


def test_group_disastervqa_files_tach_theo_nguon_anh() -> None:
    from scripts.fetch_public_data import group_disastervqa_files

    files = [
        "README.md",
        "disastervqa_annotations.jsonl",
        "DisasterVQA/metadata.jsonl",  # không phải ảnh
        "DisasterVQA/MEDIC/a.jpg",
        "DisasterVQA/MEDIC/b.JPG",
        "DisasterVQA/CrisisMMD/c.png",
        "DisasterVQA/Incidents1M/d.jpeg",
        "DisasterVQA/LạHoắc/e.jpg",  # nguồn chưa được duyệt
    ]
    assert group_disastervqa_files(files) == {
        "disastervqa_medic": ["DisasterVQA/MEDIC/a.jpg", "DisasterVQA/MEDIC/b.JPG"],
        "disastervqa_crisismmd": ["DisasterVQA/CrisisMMD/c.png"],
        "disastervqa_incidents1m": ["DisasterVQA/Incidents1M/d.jpeg"],
    }


def test_group_pyronear_files_loai_anh_tong_hop_va_nguon_khong_ro() -> None:
    from scripts.fetch_public_data import group_pyronear_files

    files = [
        "README.md",
        "Pyro25/images/train/synthetic_0001.jpg",  # ẢNH TỔNG HỢP — tuyệt đối không được thành "ảnh thật"
        "Pyro25/images/train/SYNTHETIC_0002.jpg",
        "Pyro25/images/train/random_0003.jpg",  # không rõ nguồn gốc
        "Pyro25/images/train/hpwren_a.jpg",
        "Pyro25/images/val/hpwren_b.jpg",
        "Pyro25/images/test/AWF_1.jpg",
        "Pyro25/images/test/awf_2.jpg",
        "Pyro25/images/test/Pyronear_x.jpg",
        "Pyro25/images/test/pyronear_y.jpg",
        "Pyro25/labels/train/hpwren_a.txt",  # nhãn, không phải ảnh
    ]
    groups = group_pyronear_files(files)
    assert sorted(groups) == ["awf", "hpwren", "pyronear"]
    assert len(groups["awf"]) == 2  # hoa/thường gộp chung một camera
    assert len(groups["pyronear"]) == 2
    flat = [n for names in groups.values() for n in names]
    assert not any("synthetic" in n.lower() or "random" in n.lower() for n in flat)


def test_pick_balanced_chia_deu_giua_cac_nhom() -> None:
    from scripts.fetch_public_data import pick_balanced

    groups = {"a": [f"a{i:02d}" for i in range(50)], "b": [f"b{i:02d}" for i in range(50)]}
    picked = pick_balanced(groups, 20)
    assert len(picked) == 20
    assert sum(n.startswith("a") for n in picked) == 10


def test_pick_balanced_nhom_nho_nhuong_cho_nhom_lon() -> None:
    from scripts.fetch_public_data import pick_balanced

    groups = {"nho": ["n1", "n2"], "lon": [f"l{i:02d}" for i in range(100)]}
    picked = pick_balanced(groups, 12)
    assert len(picked) == 12  # phần nhóm nhỏ không đủ thì nhóm lớn bù, không bị hụt tổng
    assert {"n1", "n2"} <= set(picked)


def test_pick_balanced_khong_lay_qua_so_co_va_xu_ly_rong() -> None:
    from scripts.fetch_public_data import pick_balanced

    assert pick_balanced({"a": ["x", "y"]}, 10) == ["x", "y"]
    assert pick_balanced({}, 5) == []
    assert pick_balanced({"a": ["x"]}, 0) == []


def test_list_images_under_chi_lay_anh_trong_thu_muc_chi_dinh() -> None:
    from scripts.fetch_public_data import list_images_under

    files = ["README.md", "images/a.jpg", "images/b.PNG", "images/c.csv", "other/d.jpg", "valid/images/e.jpeg"]
    assert list_images_under(files, ("images/",)) == ["images/a.jpg", "images/b.PNG"]
    assert list_images_under(files, ("images/", "valid/images/")) == [
        "images/a.jpg",
        "images/b.PNG",
        "valid/images/e.jpeg",
    ]
