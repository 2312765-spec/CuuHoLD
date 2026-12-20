# Phân loại mức độ khẩn cấp của SOS (bản đề xuất)

> Bản nháp 2026-12-13, viết để giảng viên góp ý trước khi code. Chưa có dòng code nào làm theo tài liệu này.
> Hiện tại hệ thống chỉ suy ra mức độ từ **loại** sự cố (`frontend/src/constants/sosMucDo.ts`), backend không lưu mức độ.

## 1. Vấn đề cần giải quyết

Bảng cũ gán cố định `fire` (cháy) = Nguy kịch, `flood` (lũ) = Nặng... nên:

- Chảy dầu trong bếp và cháy rừng lan rộng có người mắc kẹt được xếp **ngang nhau**.
- Lũ có người đang bị nước cuốn lại xếp **dưới** một vụ cháy nhỏ đã dập được.
- Người điều phối không có căn cứ để trả lời "vì sao ca này được xử lý trước ca kia".

Tài liệu này đề xuất tính mức độ từ **loại sự cố cộng với tình huống cụ thể**: nạn nhân trả lời vài câu có/không, hệ thống suy ra cấp 1–4, người điều phối được chỉnh lại.

## 2. Tham khảo từ các nguồn chính thống — và điều rút ra

**Lưu ý quan trọng:** các thang cấp độ trong văn bản pháp luật Việt Nam phần lớn đo **nguy cơ của một vùng** (theo thời tiết, mực nước...), **không** đo mức nghiêm trọng của **một vụ việc cụ thể**. Ứng dụng này cần loại thứ hai. Vì vậy các văn bản dưới đây dùng làm căn cứ và bối cảnh, không bê nguyên thang của chúng vào.

| Nguồn | Nội dung liên quan | Rút ra cho thiết kế |
|---|---|---|
| **QĐ 18/2021/QĐ-TTg** (Thủ tướng, hiệu lực 01/7/2021) — dự báo, cảnh báo, truyền tin thiên tai và cấp độ rủi ro thiên tai | Rủi ro mỗi loại thiên tai chia **tối đa 5 cấp**, mỗi cấp gắn một màu trên bản đồ. Điều 45: lũ, ngập lụt; Điều 46: lũ quét, sạt lở đất (tiêu chí ở Bảng 6 Phụ lục XII, phân theo khu vực). | Đây là cấp **cảnh báo cho cả vùng**, do cơ quan khí tượng thuỷ văn công bố. Ứng dụng có thể *hiển thị* cấp này làm bối cảnh, nhưng mức độ của từng SOS phải tính riêng. Ý tưởng "gắn màu theo cấp" dùng lại được. |
| **NĐ 156/2018/NĐ-CP**, Điều 46 (hướng dẫn Luật Lâm nghiệp) | Cấp dự báo cháy rừng gồm **5 cấp, từ cấp I đến cấp V**, chi tiết ở Mẫu số 04 Phụ lục III. UBND cấp tỉnh ban hành cấp dự báo và bảng tra. Kiểm lâm thông tin hằng ngày trên phương tiện đại chúng khi dự báo đến cấp IV, V. Theo các quy định cấp tỉnh: cấp IV là **nguy hiểm**, cấp V là **cực kỳ nguy hiểm**, khả năng cháy lớn, lan tràn nhanh. | Cấp dự báo IV–V nghĩa là đám cháy **lan nhanh hơn** → dùng làm **hệ số tăng cấp** cho SOS cháy rừng ở xã đang có cấp IV–V (mục 5.3). |
| **QĐ 37/2026/QĐ-UBND** tỉnh Lâm Đồng (29/6/2026) | Quy định cấp dự báo cháy rừng, bảng tra và mức hỗ trợ người tham gia chữa cháy rừng trên địa bàn tỉnh. | Đúng văn bản áp dụng cho tỉnh. **Chưa đọc được toàn văn** (trang tra cứu yêu cầu đăng nhập) — cần lấy bản gốc trước khi trích dẫn số liệu. |
| **Luật PCCC và CNCH số 55/2024/QH15** (hiệu lực 01/7/2025) | Định nghĩa cứu nạn: cứu người thoát khỏi nguy hiểm đang đe doạ tính mạng, sức khoẻ trong các vụ cháy, tai nạn, sự cố và tìm kiếm nạn nhân. Số báo cháy, cứu nạn cứu hộ thống nhất toàn quốc: **114**. | Tiêu chí số 1 của thang cấp độ là **mức đe doạ tính mạng**, không phải thiệt hại tài sản. SOS cháy nên nhắc nạn nhân gọi 114 song song. |
| **Thông tư 42/2026/TT-BYT** (31/10/2026) — tiếp nhận thông tin và quy trình cấp cứu ngoại viện | Nhân viên y tế trực tổng đài **113** trao đổi với người đề nghị hỗ trợ và, nếu cần, **phân loại tình trạng người bệnh**, rồi ra lệnh điều động cơ sở cấp cứu phù hợp. | Việc phân loại qua lời kể của người gọi là quy trình chính thức ở Việt Nam. Ứng dụng làm phần "hỏi" bằng nút bấm, người điều phối chốt. |
| Bài "Đằng sau cuộc gọi cấp cứu", VnExpress 28/7/2025 (Trung tâm 115 TP.HCM) — *báo chí, không phải văn bản pháp luật* | Tổng đài viên phân loại theo **3 mức**: đỏ (đe doạ tính mạng, xuất xe ngay — ngưng tim, đột quỵ, chấn thương nặng), vàng (cần đến sớm nhưng chưa ưu tiên tuyệt đối), xanh (có thể tư vấn qua điện thoại). Thông tin cần hỏi: tỉnh/bất tỉnh, thở/không thở, chảy máu, co giật, bệnh nền. Thời gian tiếp cận lý tưởng dưới 8 phút theo khuyến nghị quốc tế. | Các câu hỏi y tế ở mục 5 lấy đúng những dấu hiệu này. |
| **START** (Simple Triage and Rapid Treatment) — trang REMM của Bộ Y tế và Dịch vụ Nhân sinh Hoa Kỳ (HHS) | Phân loại nạn nhân hàng loạt theo 5 thông số: **đi lại được không, có tự thở không, nhịp thở trên/dưới 30 lần/phút, mạch quay hoặc thời gian đổ đầy mao mạch, làm theo lệnh được không**. 4 nhóm: Xanh (nhẹ, tự đi được), Vàng (trì hoãn được vài giờ), Đỏ (cần can thiệp trong vài phút, tối đa 60 phút), Đen (khó qua khỏi). | Người dân không đếm nhịp thở hay bắt mạch được, nhưng trả lời được "có đi lại được không", "có tỉnh, trả lời được không", "có thở khó không". Ứng dụng **không dùng nhóm Đen**: không phù hợp để người dân tự khai. |
| **Medical Priority Dispatch System (MPDS)** — International Academies of Emergency Dispatch | Tổng đài viên hỏi theo kịch bản cố định rồi ra **mã mức độ** (Omega, Alpha, Bravo, Charlie, Delta, Echo). Tên mức do hệ thống quy định, còn **mỗi địa phương tự quyết** điều lực lượng nào cho mỗi mức. | Tách **mức độ** (do câu trả lời quyết định) khỏi **cách đáp ứng** (do người điều phối, đội sẵn có quyết định). Chính là cách tách cấp 1–4 khỏi việc phân công đội ở mục 6. |
| Hướng dẫn mức độ khẩn cấp khi tìm người mất tích (mẫu của Sở An ninh Công cộng bang Vermont, Hoa Kỳ) | Chấm điểm theo đặc điểm người mất tích (tuổi, sức khoẻ, kinh nghiệm), thời tiết, địa hình, trang bị. Có mục bị điểm nguy hiểm nhất thì đáp ứng khẩn cấp ngay. | Câu hỏi cho loại "Lạc / mất tích" (mục 5.8). |
| StatPearls "Drowning" (NCBI) — *tài liệu y khoa* | Phần lớn nạn nhân mất ý thức trong khoảng 2 phút; tổn thương não không hồi phục thường xảy ra trong **4–6 phút**. | Đuối nước luôn ở cấp cao nhất, không cần hỏi thêm. |

**Chưa xác minh được, cố ý không dùng:** VnExpress nhắc phân loại cấp cứu 4 mức trong bệnh viện theo Thông tư 32/2023/TT-BYT, nhưng chưa tìm thấy điều khoản đó trong văn bản. Luật Phòng thủ dân sự 2023 có 3 cấp độ phòng thủ dân sự (Điều 7), nhưng đó là cấp độ áp dụng biện pháp của chính quyền, không phải mức độ một vụ việc.

## 3. Nguyên tắc thiết kế

1. **Một thang chung 4 cấp cho mọi loại sự cố**, định nghĩa theo mức đe doạ tính mạng. Người điều phối so được ca cháy với ca lũ trên cùng một thang.
2. **Nạn nhân không tự chọn "cấp mấy".** Họ trả lời tối đa 3 câu có/không bằng ngôn ngữ đời thường. Hệ thống tính cấp.
3. **Không làm chậm SOS.** Gửi SOS trước, câu hỏi hiện **sau khi SOS đã gửi đi** (giống cách gửi ảnh hiện trường). Không trả lời thì vẫn được cứu.
4. **Thiếu thông tin thì nghiêng về cấp cao.** Bỏ qua câu hỏi → giữ cấp mặc định của loại (bảng mục 5), bằng mức của bảng cũ, nên không ca nào bị hạ cấp chỉ vì không trả lời.
5. **Người điều phối là người chốt.** Cấp do nạn nhân khai chỉ là cấp *ban đầu*. Người điều phối chỉnh được sau khi gọi xác minh, và mọi lần chỉnh được ghi vào dòng thời gian của SOS.
6. **Cấp cao nhất thắng.** Một ca có nhiều dấu hiệu thì lấy cấp cao nhất trong các câu trả lời "có".

## 4. Thang 4 cấp

| Cấp | Tên | Ý nghĩa | Tương ứng tham khảo | Màu trên bảng điều phối |
|---|---|---|---|---|
| **4** | Nguy kịch | Đe doạ tính mạng **ngay**: bất tỉnh, không thở, đang bị nước cuốn, bị vùi lấp, mắc kẹt trong đám cháy | START Đỏ, 115 Đỏ | Đỏ |
| **3** | Nghiêm trọng | Có người bị thương, mắc kẹt hoặc tình hình **đang xấu đi**, nhưng chưa nguy kịch ngay | Giữa START Đỏ và Vàng | Cam |
| **2** | Trung bình | Cần hỗ trợ, đang an toàn tạm thời, chờ được vài giờ | START Vàng, 115 Vàng | Vàng |
| **1** | Thấp | Không ai gặp nguy hiểm trực tiếp, chủ yếu thiệt hại tài sản hoặc cần kiểm tra | START Xanh, 115 Xanh | Xanh |

Không đặt mục tiêu thời gian tiếp cận cho từng cấp: không có văn bản chính thức nào quy định, và thời gian thực tế phụ thuộc địa hình, số đội sẵn có.

## 5. Câu hỏi và cách tính cấp theo từng loại

Mỗi dòng "Có → cấp N" nghĩa là trả lời "Có" thì cấp ít nhất là N. Lấy cấp cao nhất trong các câu "Có".

### 5.1 Đuối nước (`drowning`) — mặc định cấp 4

| Câu hỏi | Có → |
|---|---|
| Người đó đã được đưa lên bờ, **tỉnh táo và thở bình thường**? | 3 (vẫn cần kiểm tra y tế) |

Không có câu nào hạ dưới cấp 3. Lý do: tổn thương não sau 4–6 phút (StatPearls).

### 5.2 Cháy nhà, công trình (`fire`, câu đầu chọn "Nhà, công trình") — mặc định cấp 4

| Câu hỏi | Có → |
|---|---|
| Có người còn **mắc kẹt** bên trong? | 4 |
| Có người bị bỏng, ngạt khói? | 3 |
| Lửa đang **lan sang nhà bên cạnh**? | 3 |
| Đám cháy nhỏ, mọi người đã ra ngoài an toàn? | 2 |
| Lửa đã tắt, chỉ cần kiểm tra? | 1 |

Ứng dụng nhắc gọi **114** song song.

### 5.3 Cháy rừng (`fire`, câu đầu chọn "Rừng, nương rẫy") — mặc định cấp 3

| Câu hỏi | Có → |
|---|---|
| Có người **mắc kẹt** trong hoặc gần đám cháy? | 4 |
| Lửa đang tiến về phía **nhà dân, khu dân cư**? | 4 |
| Đám cháy đang **lan rộng nhanh**? | 3 |
| Đám cháy nhỏ, xa khu dân cư? | 2 |

**Hệ số tăng cấp:** nếu xã nơi gửi SOS đang có **cấp dự báo cháy rừng IV hoặc V** → +1 cấp (tối đa 4). Lý do: theo quy định, cấp V có khả năng cháy lớn, lan tràn nhanh (NĐ 156/2018, QĐ cấp tỉnh). Hệ thống hiện chưa có dữ liệu cấp dự báo; trước mắt người điều phối bật tay theo bản tin Kiểm lâm, về sau có thể lấy tự động nếu Chi cục Kiểm lâm có nguồn dữ liệu.

Lâm Đồng có diện tích rừng lớn nên tách cháy rừng khỏi cháy nhà. Đề xuất **không thêm loại mới** vào cơ sở dữ liệu mà hỏi thêm một câu "Cháy ở đâu?" trong loại `fire` — tránh phải sửa ràng buộc loại ở bảng `sos_requests` và mọi màn hình đang dùng 10 loại.

### 5.4 Sạt lở (`landslide`) — mặc định cấp 4

| Câu hỏi | Có → |
|---|---|
| Có người bị **vùi lấp**? | 4 |
| Nhà bị sập, hư hỏng, hoặc có người mắc kẹt, bị cô lập? | 3 |
| Đất đá **vẫn đang tiếp tục sạt**, có vết nứt mới? | +1 cấp |
| Chỉ chặn đường, không ai gặp nguy hiểm? | 1 |

Trả lời "Chỉ chặn đường" → ứng dụng gợi ý chuyển sang **Báo cáo sạt lở / chặn đường** (tính năng đã có), vì đó là cảnh báo cho cộng đồng, không cần điều đội.

### 5.5 Lũ lụt (`flood`) — mặc định cấp 3

| Câu hỏi | Có → |
|---|---|
| Có người **đang ở dưới nước hoặc bị nước cuốn**? | 4 |
| Nước đang dâng và **không lên được chỗ cao hơn**? | 4 |
| Có người già, trẻ nhỏ, người bệnh cần di dời? | 3 |
| Đang ở chỗ cao an toàn, chỉ bị cô lập, cần lương thực, nước uống? | 2 |

### 5.6 Y tế khẩn cấp (`medical`) — mặc định cấp 3

Câu hỏi lấy theo dấu hiệu tổng đài 115/113 hỏi và các thông số START mà người không chuyên trả lời được.

| Câu hỏi | Có → |
|---|---|
| Người bệnh **bất tỉnh, không trả lời được**? | 4 |
| **Không thở hoặc thở rất khó**? | 4 |
| **Chảy máu nhiều**, không cầm được? Co giật? | 4 |
| Tỉnh táo nhưng **không tự đi lại được** (gãy xương, đau dữ dội)? | 3 |
| Tỉnh táo và **tự đi lại được**? | 2 |

### 5.7 Tai nạn (`accident`) và tai nạn dã ngoại (`adventure`) — mặc định cấp 3 và 2

Dùng các câu hỏi y tế ở 5.6, thêm:

| Câu hỏi | Có → |
|---|---|
| Có người **kẹt trong xe** hoặc dưới vật nặng? | 3 |
| Nơi xảy ra **khó tiếp cận** (vực, suối, rừng sâu)? | +1 cấp |

### 5.8 Lạc, mất tích (`lost`) — mặc định cấp 2

Theo các yếu tố của hướng dẫn tìm người mất tích (đặc điểm người, thời tiết, địa hình):

| Câu hỏi | Có → |
|---|---|
| Có **trẻ nhỏ, người già, người bệnh** hoặc người bị thương? | 3 |
| Trời **sắp tối**, mưa lớn hoặc rét? | +1 cấp |
| Đang ở gần vực, suối, khu vực nguy hiểm? | +1 cấp |
| Người lớn khoẻ mạnh, an toàn, còn pin điện thoại? | 2 |

### 5.9 Nông nghiệp (`agricultural`) và Khác (`other`) — mặc định cấp 1

| Câu hỏi | Có → |
|---|---|
| Có người bị thương, ngộ độc (VD thuốc bảo vệ thực vật)? | Dùng câu hỏi y tế 5.6 |
| Chỉ thiệt hại cây trồng, vật nuôi, tài sản? | 1 |

### 5.10 Câu hỏi chung cho mọi loại

| Câu hỏi | Có → |
|---|---|
| Có **từ 3 người trở lên** cần cứu? | +1 cấp |

Mọi "+1 cấp" dừng ở cấp 4.

## 6. Cấp độ được dùng vào việc gì

1. **Thứ tự trên bảng điều phối:** cấp cao trước. Cùng cấp thì ca chưa có đội trước, rồi tới ca chờ lâu nhất.
2. **Chống bỏ quên ca cấp thấp:** ca chờ quá lâu tự được *hiển thị* như cấp trên (đề xuất: cấp 1 sau 60 phút, cấp 2 sau 30 phút). Cấp thật không đổi. Số phút cần thống nhất.
3. **Tự phân công đội:** giữ cách chọn đội đến nhanh nhất như hiện tại. Thêm: cấp 4 ưu tiên đội có **chuyên môn phù hợp** (bảng `rescue_teams` đã có cột `specialties`, VD đội y tế cho ca y tế cấp 4). Cấp 4 thì gợi ý người điều phối điều thêm đội thứ hai.
4. **Thông báo:** SOS cấp 4 chưa có đội được giao → báo người điều phối ngay. Ca cấp thấp có thể gom lại.

## 7. Dữ liệu cần lưu (để tham khảo khi code)

Thêm vào bảng `sos_requests` bằng một migration mới:

- `severity` — số 1–4.
- `severity_source` — `default` (theo loại), `triage` (theo câu trả lời), `commander` (người điều phối chỉnh).
- `people_count` — số người cần cứu, nếu có.
- `triage_answers` — câu trả lời của nạn nhân, để người điều phối xem lại lý do.

Việc tính cấp đặt ở **backend** (một hàm thuần, có unit test cho từng dòng bảng mục 5). Frontend chỉ hiển thị câu hỏi và kết quả.

## 8. Giới hạn cần nói rõ

- **Khai quá lên:** nạn nhân có thể trả lời "có" hết để được cứu trước. Vì vậy cấp do nạn nhân khai chỉ là cấp ban đầu; người điều phối chốt. Cờ "tài khoản bị cảnh báo" (huỷ trễ nhiều lần) đã có sẵn, có thể hiện cạnh cấp độ.
- **Người dân không phải nhân viên y tế:** câu hỏi chỉ dùng dấu hiệu nhìn thấy được, không đòi đếm nhịp thở, bắt mạch như START gốc.
- **Không thay cuộc gọi 113/114:** ứng dụng là kênh bổ sung cho lực lượng cứu hộ của tỉnh, không thay quy trình chính thức.
- **Ngưỡng và hệ số là đề xuất của nhóm**, dựa trên các nguồn ở mục 2, chưa được chuyên gia cứu hộ hay y tế thẩm định.

## 9. Cần giảng viên cho ý kiến

1. Thang **4 cấp** như mục 4 có phù hợp, hay nên theo **5 cấp** cho giống QĐ 18/2021?
2. Cháy rừng: tách bằng câu hỏi trong loại "Cháy" (đề xuất), hay thêm hẳn một loại SOS mới?
3. Có cần thêm loại sự cố nào riêng cho Lâm Đồng (VD **lũ quét** tách khỏi lũ lụt, **sét đánh**, **ong đốt / rắn cắn** khi đi rừng)?
4. Thời gian "chờ quá lâu thì nâng ưu tiên" ở mục 6.2 nên là bao nhiêu phút?

## 10. Nguồn đã tra (2026-12-13)

- QĐ 18/2021/QĐ-TTg: [Vụ Phòng chống thiên tai — bản .doc](https://vupc.mae.gov.vn/Data/files/18_2021_QD-TTg.doc), [caselaw.vn](https://caselaw.vn/van-ban-phap-luat/364101-quyet-dinh-so-18-2021-qd-ttg-ngay-22-04-2021-cua-thu-tuong-chinh-phu-quy-dinh-ve-du-bao-canh-bao-truyen-tin-thien-tai-va-cap-do-rui-ro-thien-tai), [Báo Chính phủ (tiếng Anh)](https://en.baochinhphu.vn/print/govt-classifies-five-levels-of-natural-disaster-hazards-11140966.htm), [Thư viện Pháp luật — lũ quét, sạt lở cấp 3](https://thuvienphapluat.vn/phap-luat/lu-quet-sat-lo-dat-thuoc-rui-ro-thien-tai-cap-do-3-xac-dinh-the-nao-sap-nha-do-lu-quet-sat-lo-dat-d-545708-175482.html)
- NĐ 156/2018/NĐ-CP Điều 46: [hethongphapluat.com](https://hethongphapluat.com/nghi-dinh-156-2018-nd-cp-huong-dan-luat-lam-nghiep/dieu-46), [FAOLEX](https://faolex.fao.org/docs/pdf/vie223726.pdf)
- QĐ 37/2026/QĐ-UBND Lâm Đồng: [luatvietnam.vn](https://luatvietnam.vn/nong-nghiep/quyet-dinh-37-2026-qd-ubnd-lam-dong-quy-dinh-cap-du-bao-chay-rung-va-muc-ho-tro-chua-chay-439964-d2.html) (chỉ có thông tin văn bản, chưa có toàn văn)
- Phòng cháy chữa cháy rừng mùa khô ở Lâm Đồng: [Báo Lâm Đồng](https://baolamdong.vn/lam-dong-siet-chat-phong-chay-chua-chay-rung-mua-kho-419489.html)
- Luật 55/2024/QH15: [Thư viện Pháp luật](https://thuvienphapluat.vn/van-ban/Xay-dung-Do-thi/Law-55-2024-QH15-Fire-and-Rescue-637788.aspx), [Cổng PBGDPL Cần Thơ — quy định về cứu nạn cứu hộ](https://pbgdpl.cantho.gov.vn/mot-so-quy-dinh-ve-cuu-nan-cuu-ho)
- Thông tư 42/2026/TT-BYT: [Cổng Chính phủ — bản PDF](https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/11/42-byt.signed.pdf), [VietnamPlus](https://www.vietnamplus.vn/quy-dinh-moi-nhat-ve-tiep-nhan-thong-tin-va-quy-trinh-cap-cuu-ngoai-vien-post1145542.vnp)
- Phân loại 3 màu của 115: [VnExpress, "Đằng sau cuộc gọi cấp cứu"](https://vnexpress.net/dang-sau-cuoc-goi-cap-cuu-4916080.html)
- START: [REMM (HHS) — START người lớn](https://remm.hhs.gov/startadult.htm), [bản chữ](https://remm.hhs.gov/startalgotext.htm)
- MPDS: [IAED Journal — determinant codes](https://www.iaedjournal.org/determinant-codes), [Maine EMS — hướng dẫn triển khai](https://www.maine.gov/ems/sites/maine.gov.ems/files/inline-files/EMD_Priority_Dispatch_Implementation_Guide.pdf)
- Mức độ khẩn cấp tìm người mất tích: [Vermont DPS — Lost person](https://dps.vermont.gov/sites/psd/files/documents/lost_person.pdf)
- Đuối nước: [WHO — Drowning fact sheet](https://www.who.int/news-room/fact-sheets/detail/drowning), [StatPearls — Drowning (NCBI)](https://www.ncbi.nlm.nih.gov/books/NBK430833/)
