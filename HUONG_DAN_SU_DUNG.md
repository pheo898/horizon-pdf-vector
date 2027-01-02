# HƯỚNG DẪN SỬ DỤNG HORIZON PDF VECTOR — ĐA LỚP & S PEN (v2.0.30)

Tài liệu hướng dẫn thao tác nhanh cho Ban chỉ huy công trường, Kỹ thuật thi công, QA/QC, Hành chính – Nhân sự, QS/Kế toán và Ban QLDA/Tổng thầu.

---

## 1. Khởi chạy & Lưu trữ dữ liệu
- **Chạy trực tiếp:** Mở `index.html` qua máy chủ nội bộ (HTTP) hoặc GitHub Pages trên máy tính, điện thoại Android (Galaxy Note / S Pen) hoặc iPhone/iPad.
- **Tự động tách dữ liệu theo từng bản vẽ PDF:** Khi bấm **📄 Nạp PDF**, ứng dụng tự nhận diện bản vẽ theo mã nội dung (`pdfKey`) và lưu riêng lớp màu, ghim lỗi, tiến độ và chấm công cho từng file PDF.
- **Lưu trữ 3 tầng (`💾 Lưu`):** Tự lưu vào trình duyệt, tạo Mốc lưu (Checkpoint), và xuất/nhập file `.json` hoặc mã sao chép nhanh.

---

## 2. Phân quyền Phòng ban theo Chức năng (`🔐` góc trên phải)
Bấm nút vai trò ở góc trên cùng bên phải (mặc định **👑 Chỉ huy trưởng**) để chuyển phòng ban, nhập tên cán bộ thao tác và đặt **Mã PIN bảo vệ** cho các vai trò quản trị.

| Phòng ban / Vai trò | Vẽ & Tách | Tiến độ | Ghi lỗi QC | Duyệt QC | Chấm công ảnh & Danh bạ | Chốt khóa công | Lương, Tạm ứng, Thưởng/Phạt | Cloud & PIN |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **👑 Chỉ huy trưởng / Admin** | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| **📐 Kỹ thuật thi công (KTTC)** | ✓ | ✓ | ✓ | — | Xem | — | Xem | — |
| **🔍 QA / QC & Nghiệm thu** | Xem | Xem | ✓ | ✓ | Xem | — | — | — |
| **👷 Hành chính / Nhân sự** | Xem | Xem | — | — | ✓ | ✓ | ✓ | — |
| **💰 QS / Kế toán công trường** | Xem | ✓ | — | — | Xem | — | ✓ | — |
| **👁️ Ban QLDA / Tổng thầu (Chỉ xem)** | Xem | Xem | Xem | Xem | Xem | — | Xem | — |

---

## 3. Quy trình thao tác theo từng Phòng ban

### A. Kỹ thuật thi công (KTTC) — Vẽ mặt bằng, Tách khối lượng & Tiến độ Ncons
1. Bấm **📄 Nạp PDF** nạp bản vẽ kết cấu móng (`H-SS4-04-001`).
2. Chọn màu tương ứng với từng tổ đội ở thanh màu dưới cùng; dùng **✏️ Khoanh (Hybrid Lasso)** để khoanh vùng (hỗ trợ vừa vẽ tự do vừa chấm nét thẳng, khóa góc 90°, kính lúp 3×).
3. Chuyển tab **📑 Tách** để thống kê m² từng tổ/lớp, bấm **🖨️ In / PDF** để xuất PDF Vector gốc 100%.
4. Mở tab **📊 Tiến độ** → bấm **📋 Nạp KH Ncons** để nạp kế hoạch 15 hạng mục bàn giao Ncons (kèm tháo cốp pha Khu 1–3, Khu 2–3), theo dõi kế hoạch nhân công tự động theo màu tổ đội và gửi báo cáo Zalo.

### B. QA / QC — Kiểm tra Nghiệm thu Mặt bằng (7 lớp) & Xuất Biên bản Punch-list PDF
1. Bấm **📷 Nghiệm thu** trên thanh trên cùng → bấm **✅ Nạp 7 lớp Nghiệm thu** (Thép chờ vách/cột, Hố H1/H2 cắt mí tạo gờ, Vết nứt mạch ngừng BT, Cắt trám ty, Defect bê tông, Tháo cốp pha còn lại, Dọn vệ sinh).
2. Chọn công cụ **📝 Ghim chữ**, chấm vào vị trí có lỗi trên bản vẽ → nhập nội dung lỗi và bấm **📷 Chụp/Thêm ảnh** trực tiếp từ điện thoại.
3. Bấm vào nhãn **TRƯỚC / SAU** trên từng ảnh để phân biệt ảnh **Trước xử lý** và **Sau xử lý**. Hệ thống tự sinh mã lỗi (`TC-01`, `H12-01`, `MN-01`...).
4. Khi mời Tổng thầu Phú Xuân đi nghiệm thu bàn giao, mở **📷 Nghiệm thu** → lọc lớp/trạng thái → bấm **🖨️ Biên bản Punch-list PDF** để in hoặc lưu PDF có sơ đồ chấm đỏ, bảng ảnh Trước–Sau và khung ký tên 3 bên.

### C. Hành chính / Nhân sự & QS — Chấm công bằng ảnh Vào/Tan ca & Bảng lương tháng
1. Mở tab **👷 Công nhật** → bấm **👥 Danh bạ CN** để nhập công nhân kèm ảnh chân dung (hoặc dùng **📋 Nhập nhanh nhiều người** dán từ Excel: `Họ tên | Tổ đội | Nghề | Đơn giá`).
2. Đầu ca và cuối ca, bấm **📷 Chấm công ảnh**:
   - Chọn **🌅 Ảnh Vào ca** hoặc **🌇 Ảnh Tan ca**, kiểm tra giờ ca, tổ đội và tích chọn **🕒 Đóng dấu ngày/giờ lên ảnh**.
   - Bấm **📸 Chụp / Tải ảnh cả tổ**, sau đó kéo khung quanh từng công nhân (hoặc bấm **✨ Tự tách khuôn mặt**).
   - Đối chiếu song song `[Ảnh cắt] ↔ [Ảnh danh bạ]` để chọn tên, hoặc bấm **➕ Lưu người này vào Danh bạ** nếu là công nhân mới.
   - Bấm **✅ Áp vào bảng chấm công ngày** (tự động tính giờ thường + giờ tăng ca OT).
3. Kiểm tra bảng chấm công trực quan trong ngày, dùng nút chấm nhanh (`✓ 8h`, `½ 4h`, `🌙 +2h`, `✕`), cuối ngày bấm **🔓 Chốt khóa ngày** để khóa chỉnh sửa.
4. Bấm **🔄 Đẩy sang phiếu năng suất** để nhập khối lượng hoàn thành trong ngày, phân loại rõ **🏗️ Công sản lượng chính** vs **🔧 Công phát sinh / Sửa lỗi** và chấm điểm hiệu suất theo định mức **TT 38/2026/TT-BXD**.
5. Cuối tháng bấm **📅 Tổng hợp tháng** để xem ma trận 28–31 ngày × từng công nhân, nhập **Tạm ứng** và **Thưởng/Phạt** để tính **Thực lĩnh**, sau đó bấm **📋 Copy Zalo bảng tháng** hoặc **⬇️ Xuất CSV bảng lương tháng** mở bằng Excel.

---

## 4. Đồng bộ nhiều thiết bị (Supabase Cloud) & iPhone (iOS)
- **Cloud (`☁️ Cloud`):** Chạy kịch bản `SUPABASE_SETUP.sql` trên dự án Supabase, nhập `URL`, `Anon Key` và `Mã phòng bí mật`. Dùng nút sao chép mã nối nhanh `HZC1:...` để gửi cho máy điện thoại/tablet khác kết nối trong 1 lần dán.
- **iPhone / iPad:** Khi xuất PDF hoặc CSV, dùng nút **Lưu vào Tệp / Gửi Zalo** trong hộp thoại hiện ra để lưu thẳng về máy.


### D. Chấm công nhanh Tổ công nhật tuyển ngoài (`🚌 Tổ tuyển ngoài`)
1. Trong tab **👷 Công nhật**, bấm **🚌 Tổ tuyển ngoài** (hoặc **➕ Chấm công tổ tuyển ngoài**).
2. Tải ảnh chụp tập thể **🌅 Ảnh Vào ca** và **🌇 Ảnh Tan ca** (tự đóng dấu ngày–giờ–tên tổ).
3. Chọn **🔵 Chấm Thợ** hoặc **🟠 Chấm Phụ** rồi chạm trực tiếp lên từng người trên ảnh (hoặc bấm **✨ Tự đếm mặt**) → hệ thống tự đếm số Thợ chính, số Phụ và quân số Tan ca.
4. Nhập giờ Vào ca – Tan ca & giờ nghỉ trưa → tự tính **Tổng giờ làm/người**, **Giờ thường**, **Giờ tăng ca (OT)**, tổng giờ công cả tổ và **Thành tiền** theo 2 đơn giá Thợ / Phụ. Hỗ trợ đẩy sang phiếu năng suất, Copy Zalo và xuất CSV.
