# Horizon PDF Vector — Đa Lớp & S Pen (Bản tách 3 file)

Bản tách mã nguồn từ `horizon-pdf-vector-spen_2.html` (bản đã vá `DOMMatrix` hatch khi xuất PNG, dọn `renderVisibleHiResTile()`, dịch kính lúp `#loupeWrap` khi mở tìm kiếm và sửa `dragleave`).

## Cấu trúc thư mục

- `index.html` — khung HTML5 giao diện, liên kết `./styles.css` và `./app.js` (không dùng ES module nên mở được cả trực tiếp lẫn qua HTTP).
- `styles.css` — toàn bộ CSS thuần phẳng, tương thích iOS Safari, Chrome, Samsung Internet và WebView.
- `app.js` — toàn bộ logic PDF.js Vector, dựng tile HiDPI, công cụ vẽ & tô màu, S Pen (Galaxy Note 10+), lưu 3 tầng, ghi chú màu, **bộ 7 lớp Kiểm tra Nghiệm thu & Hoàn thiện mặt bằng bật/tắt độc lập (Thép chờ vách/cột, Hố H1/H2 cắt mí tạo gờ, Vết nứt giáp nối/mạch ngừng BT, Cắt trám lỗ ty, Defect bê tông, Tháo cốp pha, Dọn vệ sinh) kèm ghim lỗi chụp ảnh trực tiếp bằng camera điện thoại (tự nén JPEG, tối đa 4 ảnh/điểm, phóng to lightbox, modal `📷 Nghiệm thu` nhảy thẳng tới vị trí lỗi & báo cáo Zalo)**, công cụ Viết tay hỗ trợ chuyển nhanh giữa `✍️ Bút vẽ` và `⌨️ Bàn phím` gõ ghi chú trực tiếp nhiều dòng với 3 cỡ chữ (`Nhỏ`/`Vừa`/`Lớn`), công cụ Khoanh lai (tự do + nét thẳng nhiều điểm có Snap/90°/lùi nét), tách lớp xuất PNG/PDF nhiều trang, xuất PDF Vector gốc 100% siêu nét qua `pdf-lib` & in trực tiếp (`🖨️ In / PDF`), tab `📊 Tiến độ` (15 hạng mục riêng Ncons gắn màu tổ đội & tính nhân công/ngày), tab `👷 Công nhật` (OT hệ số tùy chỉnh + 25 định mức TT 12/2021/TT-BXD), đồng bộ Supabase Cloud và hook kiểm thử `window.__HORIZON_DEBUG__`.
- `horizon_sample_project.json` — dữ liệu mẫu (`schemaVersion: 2`) để kiểm thử nhập/xuất, tính diện tích và nhãn.
- `TEST_CHECKLIST.md` — ma trận kiểm thử `REG-01` → `SPLIT-01` và lưu ý kỹ thuật cho agent kiểm thử.

> Lưu ý: Gói này không kèm file PDF gốc `20112026.Đào đất - Horizon.pdf` để giữ gói nhẹ và an toàn khi đẩy lên GitHub. Đặt file PDF cùng thư mục ngoài máy khi cần chạy kiểm thử PDF thực tế.

## Cách chạy nhanh

### 1. Chạy qua HTTP server cục bộ (khuyên dùng)
```bash
python3 -m http.server 8080
```
Mở `http://localhost:8080` (hoặc truy cập qua IP LAN từ điện thoại để test cảm ứng / S Pen).

### 2. Mở trực tiếp hoặc đưa lên GitHub Pages
- Giữ `index.html`, `styles.css`, `app.js` nằm cùng một thư mục.
- Nếu đưa lên GitHub Pages, giữ cố định URL/tên file để trình duyệt giữ lại dữ liệu `localStorage` và `IndexedDB` giữa các lần mở.
- Khi cần đọc PDF vector, thiết bị cần kết nối mạng lần đầu để tải PDF.js `3.11.174` từ CDN (`cdnjs` -> dự phòng `jsdelivr`).

## Khóa lưu trữ & Chuẩn tọa độ

- Hệ tọa độ thế giới: point PDF ở `scale = 1.0` (độc lập với zoom và `devicePixelRatio`).
- Tỉ lệ mặc định Horizon: `DEFAULT_MM_PER_PT = 94.6334` (kiểm chứng chéo từ `X1-1..X1-22`, `Y1-17..Y1-1`, `Y14..Y1`).
- Khung tham chiếu Khối H2 mặc định: `{ x: 400, y: 1210, w: 1280, h: 990 }`.
- `localStorage["horizon_v2_state"]`: trạng thái bản đang mở.
- `localStorage["horizon_v2_docs"]`: kho lưu riêng từng bản PDF theo mã định danh nội dung (`pdfKey`), đảm bảo mở bản PDF khác sẽ không hiện lớp màu cũ.
- `localStorage["horizon_v2_checkpoints"]`: tối đa 15 mốc lưu nhanh.
- `IndexedDB`: database `horizon_pdf_db_v2`, store `pdfs`, lưu file PDF nhị phân theo từng `pdfKey` (kèm con trỏ `"current_pdf"`) để chuyển qua lại nhiều bản vẽ ngay trong hộp thoại Lưu.
- Dự phòng di động: xuất/nhập `.horizon.json` và mã Base64 UTF-8 tiền tố `HZN1:`.

## Quy tắc chống hồi quy khi sửa ở chat khác / Codex / Claude Code

1. Giữ CSS thuần phẳng: không dùng Tailwind, không dùng `@layer`, không nạp stylesheet CDN ngoài; mọi modal/overlay phải mặc định `display: none`.
2. Mặc định công cụ `pan` khi mới mở; giữ thanh công cụ 2 tầng nằm gọn trong `100dvh` + `env(safe-area-inset-bottom)`.
3. Mặc định `labelMode: "off"` để nhãn không đè lên ô vẽ; thông tin vùng hiển thị ở `#selectionBar` đáy màn hình.
4. Giữ nguyên `<link rel="stylesheet" href="./styles.css">` và `<script src="./app.js"></script>` cùng các khóa `localStorage`/`IndexedDB` để không mất dữ liệu cũ.
5. Nếu xuất bản lại dữ liệu đang vẽ dở trước khi nâng cấp URL, hãy bấm **Lưu -> Xuất .horizon.json** hoặc tạo mã `HZN1:`.

## Prompt mẫu để dùng khi sang chat mới hoặc giao cho agent khác

```text
Tôi đính kèm dự án web Horizon PDF Vector gồm 3 file `index.html`, `styles.css`, `app.js` (cùng `horizon_sample_project.json` và `TEST_CHECKLIST.md`).
Hãy giữ nguyên kiến trúc PDF.js 3.11.174 (2 CDN dự phòng), hệ tọa độ point PDF scale=1.0 (`DEFAULT_MM_PER_PT = 94.6334`), khóa lưu trữ `horizon_v2_state` / `horizon_v2_checkpoints` / `horizon_pdf_db_v2`, và `window.__HORIZON_DEBUG__`.
Bắt buộc tuân thủ 3 quy tắc chống hồi quy: CSS thuần phẳng (mọi modal/overlay mặc định `display: none`), mặc định công cụ `pan` trong khung `100dvh`, và mặc định `labelMode: "off"`.
Hãy chỉ sửa đúng file/khối liên quan (hoặc đưa patch rõ ràng) cho yêu cầu sau:
[Viết yêu cầu sửa tại đây]
```

## Đồng bộ đa thiết bị với Supabase Cloud (`v2.0.7`)

Ứng dụng hỗ trợ đồng bộ trực tiếp lớp màu, vùng vẽ, nét viết, ghi chú, mốc lưu và cả file PDF gốc giữa PC, iPhone và Samsung Galaxy Note 10+ qua **Supabase** (không cần thư viện SDK ngoài, không lưu khóa bí mật trong mã nguồn GitHub):

1. Tạo một project miễn phí trên [Supabase](https://supabase.com), vào **SQL Editor** và chạy toàn bộ nội dung file `SUPABASE_SETUP.sql` (hoặc bấm `☁️ Cloud` → `📜 Xem SQL cài Supabase` ngay trong ứng dụng để copy).
2. Vào **Project Settings → API** lấy `Project URL` và `Anon / Publishable Key`.
3. Mở trang web trên GitHub Pages, bấm **`☁️ Cloud`**, dán URL + Key, đặt một **Mã phòng bí mật** (≥4 ký tự, ví dụ `horizon-h2-2026-xyz`) rồi bấm **`🔌 Lưu & Kiểm tra kết nối`**.
4. Bấm **`📋 Tạo & Copy mã HZC1`** gửi qua Zalo sang iPhone / Note 10+, dán vào ô `HZC1` rồi bấm **`📥 Nối từ mã HZC1`** — tất cả các máy sẽ tự đồng bộ chung kho dữ liệu.


## Cập nhật v2.0.18 — Bảng chấm công chi tiết bằng ảnh Vào ca / Tan ca & Danh bạ công nhân
- **Danh bạ công nhân kèm ảnh chân dung (`👥 Danh bạ CN`)**: lưu Họ tên, Mã CN/SĐT, Tổ đội, Nghề, Đơn giá công chuẩn và ảnh chân dung nén nhẹ (180px JPEG), hỗ trợ dán nhập nhanh nhiều công nhân.
- **Chấm công bằng ảnh chụp cả tổ (`📷 Chấm công ảnh`)**: tải/chụp riêng **🌅 Ảnh Vào ca** và **🌇 Ảnh Tan ca**, kéo khung trực tiếp (chuột/tay/S Pen) hoặc dùng nút **✨ Tự tách khuôn mặt** để tách từng công nhân từ ảnh cả tổ, đối chiếu song song `[Ảnh tách] ↔ [Ảnh danh bạ]` hoặc bấm `➕ Lưu người này vào Danh bạ`.
- **Bảng chấm công chi tiết trực quan**: hiển thị ngay trong tab `👷 Công nhật` gồm ảnh tập thể Vào ca/Tan ca, ảnh tách từng người, giờ vào–ra tự tính giờ thường + giờ tăng ca, nút chấm nhanh (`✓ 8h`, `½ 4h`, `🌙 +2h`, `✕`), nút `🔄 Đẩy sang phiếu năng suất`, `📋 Copy Zalo chấm công` và `⬇️ CSV chi tiết`.


## Cập nhật v2.0.19 — Bảng tổng hợp chấm công theo tháng & Bảng lương công nhật
- **Ma trận chấm công 28–31 ngày × từng công nhân (`📅 Tổng hợp tháng` / `📅 Bảng tháng`)**: cột tên công nhân cố định bên trái, cột ngày đánh dấu riêng cuối tuần (T7/CN), tô màu trực quan theo trạng thái (Đủ công / Có OT / Nửa công / Vắng).
- **2 chế độ hiển thị ô**: Công quy lương (gồm hệ số OT) hoặc Giờ thường + Giờ OT; dòng tổng cuối bảng hiển thị **quân số đi làm từng ngày** và tổng công hành chính, tổng giờ OT, tổng công quy lương, tổng quỹ lương tháng.
- **Bấm 1 chạm nhảy về ngày**: bấm bất kỳ ô ngày nào trong ma trận để mở ngay bảng chấm công chi tiết ngày đó xem lại ảnh Vào/Tan ca hoặc chỉnh giờ.
- **Xuất báo cáo cuối tháng**: hỗ trợ **📋 Copy Zalo bảng tháng** và **⬇️ Xuất CSV bảng lương tháng** (mở thẳng bằng Excel, đầy đủ 31 cột ngày + cột tổng lương).


## Cập nhật v2.0.20 — Phân quyền Phòng ban (RBAC), Biên bản Punch-list PDF, Watermark & Hướng dẫn sử dụng
- **Phân quyền 6 phòng ban (`🔐` góc trên phải):** Chỉ huy trưởng/Admin, Kỹ thuật thi công, QA/QC, Hành chính/Nhân sự, QS/Kế toán, Ban QLDA/Tổng thầu (Chỉ xem) kèm mã PIN bảo vệ tùy chọn.
- **Biên bản Nghiệm thu Punch-list PDF (`🖨️ Biên bản Punch-list PDF`):** tự sinh mã lỗi theo lớp (`TC-01`, `H12-01`...), gắn nhãn ảnh **TRƯỚC / SAU** xử lý và xuất biên bản in/PDF kèm sơ đồ chấm vị trí lỗi + khung ký tên 3 bên.
- **Chấm công nâng cao:** tự đóng dấu ngày–giờ–tổ đội (watermark) lên ảnh chụp cả tổ, nút **🔒 Chốt khóa ngày**, phân loại **Công sản lượng chính** vs **Phát sinh/Sửa lỗi**, và thêm cột **Tạm ứng / Thưởng–Phạt / Thực lĩnh** trong bảng lương tháng.
- **Hướng dẫn sử dụng tích hợp:** nút **📖 Hướng dẫn** ngay trên thanh công cụ và file `HUONG_DAN_SU_DUNG.md` đi kèm trong gói.


## Cập nhật v2.0.21 — Bộ định mức nền móng & sàn hầm nhà cao tầng theo Thông tư 38/2026/TT-BXD
- **Cập nhật chuẩn pháp lý mới nhất:** chuyển toàn bộ hệ thống định mức tham chiếu từ TT 12/2021/TT-BXD sang **Thông tư 38/2026/TT-BXD** (hiệu lực 01/07/2026).
- **Mở rộng từ 25 lên 58 đầu mục định mức chuyên sâu (8 nhóm)** cho nền móng & sàn hầm nhà cao tầng: Đào đất/Phá đầu cọc/Barrette, **Cốt thép Đài móng & Móng bè** (tách ĐK ≤10/≤18/>18 mm, gia công bãi vs lắp dựng hố móng, Coupler), **Cốt thép Sàn hầm/Dầm/Cột vách** (tách ĐK ≤10/≤18/>18 mm, thép kê chân chó sàn 2 lớp, khoan cấy Epoxy, nắn chỉnh thép chờ), Cốp pha/Shoring/Giáo chống, Bê tông & Hardener, Chống thấm Waterstop/Swellstop/Màng khò, và Xử lý Defect/Bàn giao mặt bằng.
- **Bộ lọc nhóm công tác (`#normRefGroupFilter`):** lọc nhanh trong hộp thoại **📘 Bảng định mức** và bổ sung đủ đơn vị tính (`lỗ`, `mối`, `cái`, `đầu cọc`).


## Cập nhật v2.0.22 — Chấm công Tổ công nhật tuyển ngoài bằng ảnh đếm Thợ / Phụ
- **Đếm người trực tiếp trên ảnh chụp Vào ca / Tan ca (`🚌 Tổ tuyển ngoài`):** chạm/click lên từng người trên ảnh để chấm **🔵 Thợ chính** (`T1, T2...`) và **🟠 Phụ** (`P1, P2...`), hỗ trợ **✨ Tự đếm mặt (`FaceDetector`)** và tự đóng dấu ngày–giờ–tên tổ lên ảnh.
- **Tự tổng hợp giờ làm & giờ tăng ca (OT):** tự tính tổng số tiếng làm việc từ giờ Vào–Tan ca trừ nghỉ trưa, tách rõ **giờ thường** và **giờ tăng ca (OT)** (cho phép nhập riêng số Thợ/Phụ ở lại tăng ca), tự tính tổng người-giờ, tổng công quy lương và thành tiền theo 2 đơn giá Thợ chính / Phụ.
- **Tích hợp đầy đủ trong tab `👷 Công nhật`:** hiển thị bảng tổ tuyển ngoài kèm cặp ảnh Vào/Tan ca, đẩy 1 chạm sang phiếu năng suất, **📋 Copy Zalo tổ ngoài** và **⬇️ CSV tổ ngoài**.


## Cập nhật v2.0.31 — Chế độ Làm nổi bật Lớp & Tự khoanh sáng Cấu kiện trên PDF (Layer Spotlight)
- **Tự động làm nổi bật khi bấm vào tab lớp Nghiệm thu (`🔦 Nổi bật`):** làm mờ toàn bộ các lớp khác xuống 14% và phát sáng các vùng/ghim thuộc lớp đang chọn.
- **Tự quét & khoanh sáng ký hiệu cấu kiện trực tiếp trên bản vẽ PDF vector:** lớp *Thép chờ vách, cột* tự khoanh sáng `SW, W250, C1..C99, V1..V99, CORE`; lớp *Hố H1/H2* tự khoanh sáng `H1, H2, HỐ THU, PIT`; hỗ trợ nút **🔍 Từ khóa** để tùy biến từ khóa CAD riêng cho từng lớp.
- **Tương tác 1 chạm tạo ghim lỗi & điều hướng nhanh (`#layerFocusBar`):** bấm trực tiếp vào bất kỳ cấu kiện đang phát sáng nào trên PDF để mở ngay ô ghi chú kèm sẵn mã cấu kiện (VD: `[H2] `, `[SW-1] `) và chụp ảnh hiện trường; dùng `◀ / ▶` để nhảy lần lượt và `🎯 Xem hết` để zoom toàn bộ lớp.
