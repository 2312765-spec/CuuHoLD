# Con AI bản nhẹ (chạy bằng Node)

Cùng mô hình, cùng cách xử lý ảnh với bản Python ở thư mục cha, nhưng chỉ cần Node 20 trở lên. Dùng để
demo trên laptop và để nối vào web cứu hộ.

## Chạy trên Windows

Bấm đúp `chay-ai.bat`. Lần đầu nó cài thư viện và tải thân mô hình CLIP (352 MB, cần mạng), các lần sau chạy được
khi không có mạng. Trình duyệt tự mở http://127.0.0.1:8088, thả ảnh vào là thấy phần trăm.

Máy khác: `npm ci --omit=dev && npm start`.

## Nối vào web cứu hộ

Web chạy trên Render không gọi thẳng vào laptop được, nên cần một đường hầm tạm:

1. Để cửa sổ con AI chạy, mở cửa sổ lệnh thứ hai: `winget install Cloudflare.cloudflared` (một lần), rồi
   `cloudflared tunnel --url http://127.0.0.1:8088`. Nó in ra địa chỉ dạng `https://....trycloudflare.com`.
2. Đặt 3 biến môi trường cho backend trên Render:

   | Biến | Giá trị |
   |---|---|
   | `AI_IMAGE_DETECTOR_URL` | địa chỉ ở bước 1 + `/detect` |
   | `AI_IMAGE_DETECTOR_KEY` | nội dung tệp `model/khoa.txt` (tự sinh ở lần chạy đầu, không commit) |
   | `AI_IMAGE_DETECTOR_THRESHOLD` | `threshold` trong `model/head.json`, làm tròn 3 chữ số |

Mỗi lần mở lại đường hầm là địa chỉ đổi, phải sửa lại `AI_IMAGE_DETECTOR_URL`. Laptop tắt thì web vẫn chạy bình
thường, báo cáo chỉ ghi "chưa kiểm tra AI".

`/detect` luôn đòi khoá. Trang thả ảnh dùng `/demo/detect`, chỉ nhận yêu cầu từ chính máy đang chạy và từ chối mọi yêu
cầu đi qua đường hầm.

## Cập nhật mô hình

`model/head.json` là đầu phân loại xuất từ `../artifacts/model`. Huấn luyện lại xong thì chạy ở thư mục cha:

```
python -m scripts.export_lite
```

Điểm phải khớp bản Python: `src/image.js` tự viết phép co ảnh theo đúng thuật toán của Pillow, vì phép co có sẵn của
sharp cho kết quả khác.
