# Bộ phát hiện ảnh do AI tạo (chạy cục bộ)

Dịch vụ nhỏ cho backend NestJS: nhận ảnh, trả `{ "ai_probability": 0..1 }`. Backend chỉ dùng điểm này để
**gắn cờ cảnh báo** cho quản trị viên (`ai_suspected`) — không bao giờ tự duyệt hay từ chối báo cáo.
Hợp đồng nằm ở `backend/src/hazard-reports/verification/ai-detection.ts` (`HttpAiImageDetector`).

## Cách hoạt động

```
ảnh ──► chuẩn hoá như app ──► CLIP (đóng băng) ──► vector ──► hồi quy logistic ──► ai_probability
        (cạnh dài ≤1280, JPEG q75,       ViT-B/32              512 chiều          (đầu tuyến tính)
         bỏ EXIF — preprocess.py)
```

* **CLIP + đầu tuyến tính** (hướng "UnivFD", Ojha và cộng sự, CVPR 2023): không tinh chỉnh cả mạng nên cần ít
  dữ liệu, huấn luyện được trên CPU và tổng quát hoá sang bộ sinh ảnh lạ tốt hơn mạng tự huấn luyện.
* **Chuẩn hoá giống app** là điều bắt buộc: ảnh AI thường là PNG kích thước tròn, ảnh thật thường là JPEG từ máy
  ảnh. Không chuẩn hoá thì mô hình học "đuôi file/kích thước" thay vì dấu vết ảnh AI — số liệu đẹp nhưng vô dụng.
* **Đo đúng cách** — không chia ngẫu nhiên từng ảnh, mà đo ba câu hỏi riêng (`report.json`):
  * **(A)** gặp một bộ sinh ảnh AI chưa từng thấy (bỏ từng bộ một) thì bắt được bao nhiêu;
  * **(B)** gặp một *nguồn ảnh thật* chưa từng thấy thì báo động nhầm bao nhiêu (đây là phép đo quan trọng nhất,
    vì ảnh sạt lở/ngập lụt thật của người dân là một miền mà dữ liệu công khai gần như không có);
  * **(C)** học chỉ từ bộ sinh ảnh *cũ* rồi thử trên bộ sinh ảnh *đời mới* (`--new-generators`). Phép (A) cho số đẹp
    giả tạo khi bộ cùng họ vẫn nằm trong tập huấn luyện (bỏ FLUX.2 mà còn FLUX.1/3); (C) bỏ cả họ cùng lúc nên
    giống tình huống thật nhất: người dùng nộp ảnh từ công cụ ra đời *sau* khi mô hình được huấn luyện.

  Báo cáo còn có "AUC chỉ-từ-kích-thước": cao nghĩa là tập dữ liệu lệch và số liệu không đáng tin.

## Bản nhẹ chạy bằng Node (`lite/`)

Cùng mô hình, điểm trùng với bản Python, có trang thả ảnh vào xem phần trăm và chạy được bằng cách bấm đúp trên
Windows. Dùng bản này để demo hoặc nối vào web: xem `lite/README.md`. Huấn luyện lại xong nhớ chạy
`python -m scripts.export_lite`.

## Kết quả đo thật (2026-12-24) — ĐỌC TRƯỚC KHI TIN ĐIỂM SỐ

Mô hình đóng gói sẵn ở `artifacts/model/` (CLIP ViT-B/32 + hồi quy logistic, đặc trưng 512 chiều, ngưỡng gợi ý
0.626). Dữ liệu: 7605 ảnh thật (ImageNet 3500, Places365 2000, COCO 1500, FloodNet UAV 605) và 4233 ảnh AI (7 bộ
GenImage 2022–23 × 500, cộng 7 bộ sinh đời mới SDXL-Turbo, SDXL, SD 1.5, FLUX.1/2/3, Z-Image-Turbo, 64–120 ảnh mỗi
bộ, 768 px). Toàn bộ chạy trên CPU, không GPU.

| Câu hỏi | Kết quả | Đọc thế nào |
|---|---|---|
| (A) bỏ từng bộ sinh ảnh, AUC trung bình | 0.969 (bắt 84% ở FPR 5%) | **Lạc quan giả** với bộ đời mới: bộ cùng họ còn trong tập huấn luyện |
| **(C) bộ sinh ảnh đời mới chưa từng thấy** | **AUC 0.80, chỉ bắt 19% ở FPR 5%** | Con số trung thực. FLUX.x và Z-Image-Turbo chỉ bắt 7–12%; SD 1.5/SDXL/SDXL-Turbo bắt 24–35% |
| (B) báo động nhầm, nguồn thật lạ | COCO 0.3% · FloodNet UAV 5.8% · Places365 41.3% · ImageNet 36.8% | Ảnh thật *lớn* (COCO, UAV) ổn; ảnh thật *nhỏ* (256 px, ≤ 500 px) bị gắn cờ oan nhiều |
| Lối tắt kích thước | AUC 0.94 | Chỉ cần nhìn kích thước ảnh đã đoán được nhãn: một phần điểm số đến từ đây |

Chi tiết từng bộ sinh ảnh: `artifacts/model/report.json`. **Kết luận trung thực: đây là bản nền (baseline) để
chứng minh dây chuyền chạy thông suốt, CHƯA đủ tin cậy làm bộ lọc.** Nó bắt tốt ảnh của các bộ sinh ảnh đã học
nhưng bỏ lọt phần lớn ảnh từ công cụ mới, và có thể gắn cờ oan ảnh thật độ phân giải thấp. Vì backend chỉ dùng điểm
làm *cờ cảnh báo* cho quản trị viên (không tự duyệt/từ chối), việc dùng thử là an toàn, nhưng đừng coi
"không có cờ" là "ảnh thật".

⚠️ **Sửa cấu hình ngày 2026-12-24.** Bản 2026-12-20 ghép trọng số CLIP của OpenAI với hàm kích hoạt GELU, trong khi
trọng số đó cần QuickGELU; open_clip chỉ cảnh báo chứ không báo lỗi. Phát hiện khi đối chiếu với bản ONNX chính thức.
Đã đổi sang `ViT-B-32-quickgelu`, chặn cấu hình ghép nhầm và huấn luyện lại trên đúng bộ ảnh cũ: số đo gần như không đổi
(A 0,966 → 0,969; C 0,81 → 0,80), nhưng điểm giờ khớp mọi bản CLIP chuẩn. Các thí nghiệm bên dưới (đa tầng, v5, v6, sinh
cặp ảnh) đo TRƯỚC khi sửa, chưa đo lại hết.

Đã thử và **không** cứu được: (1) đặc trưng nhiều tầng của CLIP (`--feature-set multilayer`): (A) tốt hơn
(0.977) nhưng (B) tệ hơn (Places365 57%) và (C) tương đương (AUC 0.84, bắt 18%); (2) nén JPEG ngẫu nhiên ảnh AI
trước khi chuẩn hoá (`--fake-jpeg-prepass`): thay đổi không đáng kể; (3) cắt 224×224 theo điểm ảnh gốc
(`--crop-mode native`): không tốt hơn thu nhỏ. Gốc rễ là **dữ liệu**, không phải thuật toán: ảnh AI công khai chỉ
có vài cảnh (các lớp ImageNet, cảnh mộng mơ), kích thước cố định, còn ảnh thật thì khác về kích thước và nội dung.

### Thêm ảnh thiên tai thật (2026-12-21) — kết quả NGƯỢC với kỳ vọng

**Không** lấy ảnh từ bài báo/mạng xã hội: ảnh báo chí có bản quyền của toà soạn/phóng viên, nhiều ảnh chụp người thật
trong cảnh nạn, và điều khoản các trang này cấm thu thập tự động. Thay vào đó dùng các bộ ảnh thiên tai công khai
có giấy phép rõ ràng (`scripts/fetch_public_data.py --only-disaster --disaster-per-source 600`):

| Nguồn | Ảnh | Giấy phép | Ghi chú |
|---|---|---|---|
| QCRI/DisasterVQA (MEDIC, CrisisMMD, Incidents1M) | 1.392 thật | CC BY-SA 4.0 | lũ, cháy, động đất, sạt lở chụp mặt đất; thu thập 2017–2022, trước thời ảnh AI phổ biến |
| sunnyallana/flood-depth-benchmark | 300 thật | CC BY-SA 4.0 | lũ chụp gần, chỉ 224×224 |
| LibreYOLO/fire-smoke-seg | 201 thật | CC BY 4.0 | cháy/khói, chỉ 256×256 |
| pyronear/wildfires2025 | 300 thật | Apache-2.0 | camera tháp canh rừng; **đã loại** ảnh `synthetic_*` (tổng hợp) và `random_*` (không rõ nguồn) |
| athkot/fire-and-smoke-synthetic-10k | 300 **AI** | CC BY 4.0 | cháy/khói do FLUX.2-klein tạo, 640×640 |

Đã loại: `Vertex-Test/FireSmokeDataset` (tên tệp `00000-<seed>` kiểu Stable Diffusion → có thể là ảnh AI, nhãn "thật"
sẽ bị nhiễm), WildfireVLM (ảnh vệ tinh), natural-disasters-news (chỉ là bảng CSV, không có ảnh).

**Phát hiện 1 — ảnh thiên tai thật không phải điểm yếu.** Mô hình cũ, chưa từng thấy ảnh thiên tai nào, chỉ gắn cờ
nhầm 2,4–3,7% ảnh DisasterVQA/flood_closeview và 0,7% ảnh Pyronear. Ngoại lệ là ảnh 256 px (`fire_smoke_web`, 79–94%
bị gắn cờ) — chính là lối tắt kích thước đã nêu ở trên, không phải do nội dung cháy.

**Phát hiện 2 — thêm ảnh thật mà thiếu ảnh AI cùng chủ đề làm TỆ đi.** `scripts/ablate.py` huấn luyện hai lần trên
cùng dữ liệu, chỉ khác có/không có 6 nguồn ảnh thiên tai thật, chưa từng cho mô hình thấy ảnh cháy AI (`flux2_fire`),
ngưỡng cố định ở FPR 5% trên ảnh thật cũ (6 seed):

| | Bắt được ảnh cháy do AI tạo | Gắn cờ nhầm ảnh thiên tai thật |
|---|---|---|
| Không có ảnh thiên tai thật | **53–61%** | 3–4% (trừ ảnh 256 px) |
| Có ảnh thiên tai thật | **13–16%** | ≈ 0% |

Tức mô hình học lối tắt ngữ nghĩa "cảnh cháy/lũ ⇒ ảnh thật" — đúng loại ảnh mà kẻ gian sẽ dùng AI tạo. Lý do: CLIP
đóng băng mã hoá chủ yếu *nội dung*, và ảnh AI công khai gần như không có cảnh thiên tai.

**Phát hiện 3 — một bộ sinh ảnh cùng chủ đề chưa đủ.** Bản huấn luyện đầy đủ (ảnh mới + `flux2_fire`), lưu ở
`artifacts/experiments/v5_disaster/`: (A) AUC 0.957 / bắt 80%; bỏ riêng `flux2_fire` thì chỉ bắt 23%; (C) AUC 0.83,
bắt 21%; (B) mọi nguồn thiên tai thật ≤ 1,7% (trừ `fire_smoke_web` 94%). Nó học được ảnh cháy của FLUX nhưng không có
lý do để khái quát sang ảnh thiên tai của Midjourney/ChatGPT/Gemini.

**Quyết định: KHÔNG thay mô hình đóng gói** (`artifacts/model/` vẫn dùng bộ ảnh của bản 2026-12-20). Cái giá phải trả của việc hạ
cờ oan trên ảnh thiên tai thật (từ ~3% xuống ~0%) là bỏ lọt thêm ảnh thiên tai do AI tạo — sai hướng với mục đích
của bộ phát hiện. Bản v5 chỉ để đối chiếu, **đừng triển khai**.

### Ảnh AI "cùng nội dung" với ảnh thiên tai thật (2026-12-24) — giúp một phần, KHÔNG đủ

Ý tưởng (theo yêu cầu "lấy ảnh báo rồi chỉnh sửa để làm ảnh AI"): nếu mỗi ảnh thật có một bản AI **cùng nội dung**
thì mô hình không còn học được lối tắt "cảnh lũ/cháy ⇒ ảnh thật". Không lấy ảnh từ trang báo (lý do ở mục trên), cũng
**không** chỉ chỉnh độ sáng/cắt/lọc rồi gắn nhãn AI — làm vậy chỉ dạy mô hình "ảnh đã chỉnh ⇒ AI". Thay vào đó dùng chính
các ảnh thiên tai công khai đã có và cho đi qua **mô hình sinh ảnh thật** (`scripts/make_aligned_fakes.py`, mã ở
`ai_detector/aligned.py`, 27 test). Mỗi ảnh nguồn (cạnh dài ≤ 512, bội số 8) cho 4 bản:

| Bản | Nhãn | Cách tạo |
|---|---|---|
| `real/aligned_ctrl` | thật | ảnh gốc thu nhỏ đúng cỡ + JPEG q90 (đối chứng cùng kích thước) |
| `fake/aligned_vae_sd` | AI | mã hoá + giải mã bằng VAE của SD-Turbo (không nhiễu, tái hiện được) |
| `fake/aligned_vae_sdxl` | AI | như trên với `stabilityai/sdxl-vae` |
| `fake/aligned_i2i` | AI | SD-Turbo img2img, strength 0,2/0,3/0,4 (theo mã ảnh), 10 bước, lời nhắc "a news photo of a natural disaster" |

Strength do mắt thường chọn: 0,5–0,75 xoá mất nội dung thiên tai (đống đổ nát thành đường phố, nước lũ thành tranh vẽ);
0,2–0,4 còn nguyên bố cục. 240 ảnh nguồn (DisasterVQA: 90 MEDIC + 70 CrisisMMD + 80 Incidents1M) → 963 ảnh, ~85 phút trên
CPU 4 nhân (VAE ≈ 5,4 s/ảnh, img2img ≈ 10 s/ảnh). Dữ liệu sinh ra để ở `data/`, **không commit** (DisasterVQA là CC BY-SA 4.0).

**Kết quả đối chứng** (`scripts/ablate.py`, bắt ảnh cháy FLUX.2 `flux2_fire` chưa từng vào huấn luyện, ngưỡng cố định ở
FPR 5% trên ảnh thật nền, 6 seed):

| Đặc trưng / dữ liệu | Không có ảnh thiên tai thật | Có ảnh thiên tai thật | Có ảnh thật **và cặp ảnh AI cùng nội dung** |
|---|---|---|---|
| resize 224, `final` — toàn bộ dữ liệu | **54,8%** | 15,4% | 23,7% |
| resize 224, `final` — 300 ảnh/nhóm | 51,4% | 3,4% | 2,6% |
| cắt gốc 224, `final` — 300 ảnh/nhóm | 52,6% | 7,8% | 15,1% |
| cắt gốc 224, `multilayer` — 300 ảnh/nhóm | 69,0% | 17,0% | 25,4% |

Cặp ảnh cùng nội dung **có tác dụng vừa phải** (+7…8 điểm ở bản đầy đủ, ở cắt gốc và ở đa tầng; không có tác dụng ở
resize với 300 ảnh/nhóm) nhưng không bao giờ đưa tỉ lệ bắt về mức khi chưa thêm ảnh thiên tai thật.

Huấn luyện đầy đủ (resize/`final`, 10.039 thật + 5.255 AI, lưu ở `artifacts/experiments/v6_aligned/`, **đừng triển khai**):
(A) AUC 0,911, bắt 64% ở FPR 5% (mô hình đóng gói: 0,966 / 82%); (C) AUC 0,686, bắt 11,0% (đóng gói: 0,81 / 19%);
(B) báo nhầm ảnh thiên tai thật chưa từng thấy **11,5–14,2%** (v5: ≤ 1,7%), ảnh thật đối chứng `aligned_ctrl` 30,7%.
Chính các bản AI do VAE tạo khó bị phát hiện nhất: AUC chỉ 0,74–0,75, bắt 16–21% — kể cả khi hai bản VAE kia và
img2img nằm trong huấn luyện.

**Vì sao không đủ (chưa kiểm chứng hết, theo thứ tự đáng tin):**
1. Vector CLIP cuối ở 224 px chủ yếu mã hoá *nội dung*; dấu vết của bộ giải mã VAE (độ tinh) gần như mất khi thu nhỏ —
   cắt gốc/đa tầng cải thiện nhưng chưa đủ.
2. Trong cùng miền thiên tai tỉ lệ ảnh AI : ảnh thật là 3 : 1 → lối tắt đảo chiều ("cảnh thiên tai ⇒ AI"), nên cờ oan
   trên ảnh thiên tai thật chưa từng thấy tăng từ ≤ 1,7% lên 11–14%. Cân lại trọng số/số lượng có thể sửa phần này.
3. Các bản AI vẫn là họ SD, trong khi ảnh kẻ gian dùng đến từ ChatGPT/Gemini/Midjourney/FLUX — (C) theo từng họ: họ SD
   (dùng chung VAE với bản sinh) bắt 11–23%, họ FLUX/Z-Image (VAE khác) chỉ 1,6–3,4%, thấp hơn cả mô hình đóng gói.
   ⚠️ Phép (C) cho họ SD có lẫn một phần: VAE SD/SDXL nằm trong huấn luyện, nên số của họ SD hơi lạc quan.
4. Ảnh gốc, bản đối chứng và bản AI của nó gần như trùng nội dung — các số (A)/(B) trên tập có cặp bị lệch; chỉ
   `flux2_fire` (bộ sinh độc lập) là phép thử sạch.

**Quyết định: vẫn KHÔNG thay `artifacts/model/`.** Việc cần làm vẫn là mục 0 bên dưới: ảnh AI thiên tai từ nhiều công cụ
thật sự được dùng.

### Việc cần làm để dùng thật (theo thứ tự giá trị)

0. **Ảnh AI về thiên tai từ NHIỀU công cụ khác nhau — làm TRƯỚC mọi việc dưới đây.** Thêm ảnh thiên tai thật mà
   không có ảnh AI cùng chủ đề (nhiều bộ sinh ảnh, không chỉ một) làm mô hình tệ hơn (xem mục trên); tự tạo cặp ảnh
   bằng VAE/img2img chỉ cứu được một phần (mục "Ảnh AI cùng nội dung"). Gợi ý: nhờ vài người tạo mỗi công cụ ~100–200
   ảnh sạt lở/ngập lụt/đường hỏng bằng ChatGPT, Gemini, Midjourney, Grok; hoặc sinh bằng mô hình mở từ lời nhắc văn bản.
1. **Ảnh thật chụp bằng chính app** (sạt lở, ngập lụt, đường hỏng — qua camera điện thoại, đã qua bước nén của app)
   bỏ vào `data/real/anh_hien_truong/`. Đây là cách duy nhất để biết tỉ lệ cờ oan thật sự và chọn ngưỡng.
2. **Ảnh AI từ các công cụ người dùng thật sự dùng** (ChatGPT/DALL·E, Gemini, Midjourney, Grok, Meta AI…) với
   lời nhắc về sạt lở/ngập lụt, bỏ vào `data/fake/<tên công cụ>/`. Làm lại định kỳ vì công cụ ra đời liên tục.
3. Chạy lại `extract_features` + `train --new-generators <công cụ mới nhất>` và chỉ tin mô hình khi (B) trên ảnh
   thật của app ≤ ~10% và (C) bắt được phần lớn.
4. Cân nhắc dịch vụ thương mại chuyên phát hiện ảnh AI cho điểm số — cắm vào cùng giao diện `/detect`.

## Bố cục dữ liệu

```
data/real/<nguồn ảnh thật>/...     ví dụ real/anh_hien_truong, real/coco
data/fake/<bộ sinh ảnh AI>/...     ví dụ fake/sdxl, fake/midjourney, fake/dalle3
```

Cần **≥ 2 nguồn ảnh thật và ≥ 2 bộ sinh ảnh AI** thì mới đo được khả năng tổng quát hoá; thiếu thì lệnh `train`
dừng lại và **không ghi đè** mô hình cũ. Ảnh trùng nội dung bị gộp, ảnh mang hai nhãn trái ngược bị bỏ cả hai.

⚠️ Thư mục `data/` bị `.gitignore`: ảnh người dân và ảnh có bản quyền không được commit. Không dùng ảnh cào từ
mạng xã hội (điều khoản sử dụng, bản quyền, ảnh người thật). Ảnh sạt lở/ngập lụt **thật của chính nhóm** bỏ vào
`data/real/<tên nguồn>/` sẽ làm mô hình sát bài toán hơn nhiều so với ảnh phổ thông.

## Các bước

```bash
cd ml/ai-detector
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python -m pytest                      # test không cần mạng hay GPU

# 0) (tuỳ chọn) tải bộ ảnh công khai từ Hugging Face: GenImage thu nhỏ + COCO + Places365 + FloodNet +
#    ảnh AI đời mới (SDXL-Turbo, FLUX, Z-Image…), khoảng 3 GB. Giấy phép từng bộ ở đầu scripts/fetch_public_data.py
#    (phần lớn là phi thương mại).
HF_HUB_DISABLE_XET=1 python -m scripts.fetch_public_data --out data
#    thêm nhóm ảnh thiên tai (DisasterVQA, lũ, cháy, Pyronear + ảnh cháy AI), chỉ tải phần mới, ~0,6 GB:
HF_HUB_DISABLE_XET=1 python -m scripts.fetch_public_data --out data --only-disaster --disaster-per-source 600

# 1) trích đặc trưng (CPU 4 nhân: khoảng 25 ảnh/giây với ViT-B/32; ~7 phút cho 12 nghìn ảnh)
#    --feature-set final      : vector cuối của CLIP, 512 chiều (mô hình đóng gói dùng cái này)
#    --feature-set multilayer : CLS của cả 12 khối, 9216 chiều
#    --crop-mode resize|native: thu nhỏ về 224 (mặc định) hoặc cắt 224x224 theo điểm ảnh gốc
#    --fake-jpeg-prepass      : nén JPEG ngẫu nhiên (q 60–98) ảnh AI trước khi chuẩn hoá
python -m scripts.extract_features --data data --out cache/features.npz --fake-jpeg-prepass

#    Thêm dữ liệu mới mà không trích lại cái cũ: trích riêng phần mới (cùng cờ) rồi gộp. Hai tệp phải cùng
#    backbone/bộ trọng số/crop-mode/feature-set/prepass, không thì lệnh gộp dừng với lỗi.
python -m scripts.merge_features cache/features.npz cache/moi.npz --out cache/features_gop.npz

# 1b) (tuỳ chọn) đối chứng: thêm nhóm ảnh THẬT có làm mô hình bỏ lọt ảnh AI cùng chủ đề không?
python -m scripts.ablate --features cache/features.npz --probe-fake fake:flux2_fire \
  --extra-real real:disastervqa_medic,real:flood_closeview

# 1c) (tuỳ chọn) sinh ảnh AI CÙNG NỘI DUNG từ ảnh thiên tai thật (cần: pip install diffusers transformers accelerate,
#     ~11 GB trọng số, ~85 phút/240 ảnh trên CPU). Ghi vào data/real/aligned_ctrl và data/fake/aligned_*; chạy lại được
#     (bỏ qua ảnh đã làm xong). Xem mục "Ảnh AI cùng nội dung" về kết quả.
python -m scripts.make_aligned_fakes --data data \
  --per-group disastervqa_medic=90,disastervqa_crisismmd=70,disastervqa_incidents1m=80
python -m scripts.ablate --features cache/features.npz --probe-fake fake:flux2_fire \
  --config nen= --config them_that=real:disastervqa_medic \
  --config them_va_cap=real:disastervqa_medic,real:aligned_ctrl,fake:aligned_vae_sd,fake:aligned_i2i

# 2) huấn luyện + đo (A)(B)(C) + ghi artifacts/model/{head.npz,head.json,report.json}
python -m scripts.train --features cache/features.npz --out artifacts/model \
  --new-generators flux1_schnell,flux2_klein,flux3_klein,sd15_modern,sdxl_base,sdxl_turbo,z_image_turbo

# 3) thử vài ảnh bằng mắt
python -m scripts.score --model artifacts/model anh1.jpg anh2.png

# 4) chạy dịch vụ
DETECTOR_API_KEY=<khoá-ngẫu-nhiên> uvicorn service.app:app --host 127.0.0.1 --port 8088
```

Nối vào backend (đặt trong `backend/.env` hoặc biến môi trường trên máy chủ, **không commit khoá**):

```env
AI_IMAGE_DETECTOR_URL=http://127.0.0.1:8088/detect
AI_IMAGE_DETECTOR_KEY=<cùng giá trị DETECTOR_API_KEY>
AI_IMAGE_DETECTOR_THRESHOLD=<ngưỡng gợi ý trong report.json>
```

Máy không vào được Hugging Face: tải sẵn file trọng số CLIP về máy, rồi đặt `--pretrained /đường/dẫn/file`
(lúc trích đặc trưng) và `DETECTOR_BACKBONE_WEIGHTS=/đường/dẫn/file` (lúc chạy dịch vụ).

## Lối tắt độ phân giải (vì sao có `--crop-mode native`)

Ảnh AI trong GenImage có kích thước cố định (BigGAN 128, ADM/GLIDE/VQDM 256, Stable Diffusion/Wukong 512,
Midjourney 1024), còn ảnh thật thì khác. Thu mọi ảnh về 224 làm ảnh AI độ phân giải thấp bị phóng to và
nhoè — mô hình có thể học "ảnh nhoè = ảnh AI" thay vì dấu vết thật của ảnh AI. Chế độ `native` cắt vùng
224×224 theo điểm ảnh gốc để loại bớt tín hiệu đó. `report.json` luôn có `shortcut_auc` (AUC khi chỉ nhìn
kích thước/dung lượng): gần 0.5 là tốt, cao nghĩa là tập dữ liệu lệch. Thử thực tế: `native` không tốt hơn
`resize`, và AUC lối tắt vẫn ~0.94 vì kích thước ảnh gốc là thuộc tính của bộ dữ liệu, không bỏ được bằng cách
chế biến đặc trưng. Cách chữa thật là dữ liệu cân bằng (ảnh thật và ảnh AI cùng cỡ, cùng loại cảnh).

## Giới hạn — đọc trước khi tin điểm số

* **Không có bộ phát hiện ảnh AI nào đáng tin tuyệt đối.** Công cụ sinh ảnh mới thường qua mặt được mô hình đã
  huấn luyện; ảnh thật bị nén mạnh đôi khi bị chấm oan. Vì vậy điểm chỉ là *cờ cảnh báo* để người duyệt nhìn kỹ hơn.
* **Lệch phân phối**: ảnh trong app là khung hình từ camera điện thoại (đã qua nén video) rồi vẽ lại qua canvas.
  Ảnh trong tập huấn luyện là ảnh tĩnh từ nguồn khác. Phải đo lại trên *ảnh chụp thật trong app* trước khi chốt
  ngưỡng; ngưỡng trong `report.json` chỉ là điểm xuất phát.
* **Thiếu ảnh sạt lở/ngập lụt thật** thì mô hình chưa từng thấy đúng loại cảnh này; chỉ số chung không đại diện.
* **Công cụ mới lọt lưới**: đo (C) cho thấy bộ sinh ảnh ra đời sau dữ liệu huấn luyện bị bỏ lọt ~80%. Mô hình nào
  cũng sẽ lỗi thời; cần quy trình huấn luyện lại định kỳ, không phải một lần là xong.
* **Chụp lại màn hình**: app chỉ nhận ảnh chụp trực tiếp bằng camera, nên cách vượt qua dễ nhất là *chụp ảnh AI
  đang hiện trên một màn hình khác*. Không có dữ liệu nào ở đây về trường hợp đó — bộ phát hiện này gần như vô
  hiệu với nó. Đây là lý do app còn có đối chiếu nhiều góc, la bàn, GPS (backend, `capture-set.ts`).
* **Giấy phép dữ liệu**: Tiny-GenImage CC BY-NC-SA 4.0, Places365 chỉ cho học thuật, COCO theo giấy phép Flickr
  từng ảnh, FloodNet CC BY-SA 4.0, 768px-AI-generated-images Apache-2.0. Mô hình huấn luyện từ chúng chỉ nên dùng
  phi thương mại (đồ án, nghiên cứu). Không đưa dữ liệu vào repo (`data/` bị `.gitignore`).
* **Triển khai**: PyTorch + CLIP ViT-B/32 cần khoảng 1 GB RAM — không chạy được trên gói miễn phí 512 MB của
  Render. Chạy trên máy riêng của nhóm hoặc máy chủ có ≥ 2 GB RAM; backend đã chịu được dịch vụ này tắt (điểm = null,
  nghĩa là "chưa kiểm tra", không bao giờ bị hiểu là "ảnh sạch").
* Mỗi lần suy luận xếp hàng 1 luồng (CPU); backend chờ tối đa 8 giây rồi bỏ qua.
