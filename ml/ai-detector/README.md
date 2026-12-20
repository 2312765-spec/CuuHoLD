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

## Kết quả đo thật (2026-12-20) — ĐỌC TRƯỚC KHI TIN ĐIỂM SỐ

Mô hình đóng gói sẵn ở `artifacts/model/` (CLIP ViT-B/32 + hồi quy logistic, đặc trưng 512 chiều, ngưỡng gợi ý
0.634). Dữ liệu: 7605 ảnh thật (ImageNet 3500, Places365 2000, COCO 1500, FloodNet UAV 605) và 4233 ảnh AI (7 bộ
GenImage 2022–23 × 500, cộng 7 bộ sinh đời mới SDXL-Turbo, SDXL, SD 1.5, FLUX.1/2/3, Z-Image-Turbo, 64–120 ảnh mỗi
bộ, 768 px). Toàn bộ chạy trên CPU, không GPU.

| Câu hỏi | Kết quả | Đọc thế nào |
|---|---|---|
| (A) bỏ từng bộ sinh ảnh, AUC trung bình | 0.966 (bắt 82% ở FPR 5%) | **Lạc quan giả** với bộ đời mới: bộ cùng họ còn trong tập huấn luyện |
| **(C) bộ sinh ảnh đời mới chưa từng thấy** | **AUC 0.81, chỉ bắt 19% ở FPR 5%** | Con số trung thực. FLUX.x và Z-Image-Turbo chỉ bắt 10–15%; SD 1.5/SDXL/SDXL-Turbo bắt 27–33% |
| (B) báo động nhầm, nguồn thật lạ | COCO 0.6% · FloodNet UAV 8.9% · Places365 28.9% · ImageNet 40.4% | Ảnh thật *lớn* (COCO, UAV) ổn; ảnh thật *nhỏ* (256 px, ≤ 500 px) bị gắn cờ oan nhiều |
| Lối tắt kích thước | AUC 0.94 | Chỉ cần nhìn kích thước ảnh đã đoán được nhãn: một phần điểm số đến từ đây |

Chi tiết từng bộ sinh ảnh: `artifacts/model/report.json`. **Kết luận trung thực: đây là bản nền (baseline) để
chứng minh dây chuyền chạy thông suốt, CHƯA đủ tin cậy làm bộ lọc.** Nó bắt tốt ảnh của các bộ sinh ảnh đã học
nhưng bỏ lọt phần lớn ảnh từ công cụ mới, và có thể gắn cờ oan ảnh thật độ phân giải thấp. Vì backend chỉ dùng điểm
làm *cờ cảnh báo* cho quản trị viên (không tự duyệt/từ chối), việc dùng thử là an toàn, nhưng đừng coi
"không có cờ" là "ảnh thật".

Đã thử và **không** cứu được: (1) đặc trưng nhiều tầng của CLIP (`--feature-set multilayer`): (A) tốt hơn
(0.977) nhưng (B) tệ hơn (Places365 57%) và (C) tương đương (AUC 0.84, bắt 18%); (2) nén JPEG ngẫu nhiên ảnh AI
trước khi chuẩn hoá (`--fake-jpeg-prepass`): thay đổi không đáng kể; (3) cắt 224×224 theo điểm ảnh gốc
(`--crop-mode native`): không tốt hơn thu nhỏ. Gốc rễ là **dữ liệu**, không phải thuật toán: ảnh AI công khai chỉ
có vài cảnh (các lớp ImageNet, cảnh mộng mơ), kích thước cố định, còn ảnh thật thì khác về kích thước và nội dung.

### Việc cần làm để dùng thật (theo thứ tự giá trị)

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

# 1) trích đặc trưng (CPU 4 nhân: khoảng 25 ảnh/giây với ViT-B/32; ~7 phút cho 12 nghìn ảnh)
#    --feature-set final      : vector cuối của CLIP, 512 chiều (mô hình đóng gói dùng cái này)
#    --feature-set multilayer : CLS của cả 12 khối, 9216 chiều
#    --crop-mode resize|native: thu nhỏ về 224 (mặc định) hoặc cắt 224x224 theo điểm ảnh gốc
#    --fake-jpeg-prepass      : nén JPEG ngẫu nhiên (q 60–98) ảnh AI trước khi chuẩn hoá
python -m scripts.extract_features --data data --out cache/features.npz --fake-jpeg-prepass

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
