# Danh sách kiểm thử — Horizon PDF Vector (Bản tách 3 file)

Chưa có trình duyệt headless / Node.js trong môi trường đóng gói, nên gói mới vượt qua kiểm tra tĩnh (HTML/CSS/JS/DOM IDs). Agent kiểm thử nên phục vụ thư mục qua HTTP server cục bộ và chạy Playwright trên cả viewport mobile `390×844` (touch) và desktop `1440×900`.

## Ma trận kiểm thử

| Mã | Nhóm | Kịch bản | Tiêu chí đạt |
| :--- | :--- | :--- | :--- |
| **REG-01** | Hồi quy vỡ CSS | Mở `index.html` trên `390×844` và `1440×900` | Không màn hình đen, không lộ modal/nút `✕` phóng to khi mới mở, 0 lỗi console/pageerror |
| **REG-02** | Hồi quy mất thanh công cụ | Kiểm tra `#topBar` và `#bottomDock` trên `390×844` | Đủ 2 tầng (lớp màu + 9 công cụ) nằm gọn trong `100dvh`, mặc định công cụ `pan` |
| **REG-03** | Hồi quy nhãn đè ô vẽ | Nhập `horizon_sample_project.json` | Mặc định `labelMode === "off"`, bảng chú thích nổi tắt, thông tin vùng hiện ở `#selectionBar` đáy khi chọn |
| **MATH-01** | Diện tích & chu vi mẫu | Nhập `horizon_sample_project.json` (`94.6334 mm/pt`) | `Vùng 1` = ~`317.6 m²` (chu vi ~`71.35 m`), `Vùng 2` = ~`913.5 m²` (chu vi ~`121.13 m`) |
| **PDF-01** | Nạp PDF & tự hiệu chuẩn | Nạp `20112026.Đào đất - Horizon.pdf` qua UI hoặc `loadPdfArrayBuffer` | `mmPerWorldPx` nằm quanh `94.63 ± 0.5%`, tìm đủ 3 cặp trục, zoom `250%` kích hoạt `#pdfHiResCanvas` |
| **PDF-03** | Tách lớp màu theo từng PDF | Vẽ 1 vùng màu trên PDF A, nạp PDF B khác, sau đó nạp lại PDF A (hoặc bấm Mở trong danh sách Bản vẽ PDF đã lưu) | PDF B mở lên trống hoàn toàn (0 vùng cũ); khi mở lại PDF A thì đúng vùng màu và ghi chú của PDF A tự khôi phục |
| **PDF-02** | Tìm kiếm & Zoom H2 | Bấm `H2`, tìm `SW-1` hoặc `H2-PC` | Vùng nhìn căn vào Khối H2, khoanh sáng và nhảy kết quả; `#loupeWrap` tự dịch xuống `top: 56px` khi mở thanh tìm kiếm |
| **DRAW-01** | Tâm ngắm + Kính lúp 3× | Chọn `rect`/`polygon`/`measure` trên `<= 900px` | Hiện `#crosshairOverlay` và `#loupeWrap`, kéo 1 ngón trượt nền, `←↑↓→` dịch `1 px`, `Chốt điểm` tạo đúng đỉnh |
| **DRAW-03** | Khoanh lai (Tự do + Nét thẳng + Snap/90°) | Chọn `✏️ Khoanh`, chuyển sang `📏 Nét thẳng` chấm 2 đỉnh có `🧲 Snap`/`📐 90°`, chuyển sang `✏️ Tự do` kéo 1 đoạn cong nối tiếp, bấm `↶ Lùi` để bỏ cả đoạn cong, vẽ lại rồi bấm `✓ Khép & Tô` | Giữ nguyên điểm đang vẽ khi đổi chế độ; `↶ Lùi` lùi trọn 1 nét tự do hoặc 1 đỉnh thẳng; hỗ trợ kính lúp 3× khi chọn `📏 Nét thẳng` trên mobile; khép thành 1 vùng hợp nhất |
| **DRAW-02** | Thùng sơn & Sửa đỉnh | Vẽ 1 vùng, đổi màu/kiểu tô bằng `bucket`, kéo đỉnh & bấm `+` giữa cạnh | Đổi đúng lớp/hatch, cập nhật diện tích `m²` trực tiếp, double-click xóa đỉnh (giữ tối thiểu 3 đỉnh) |
| **HIST-01** | Undo / Redo / Xóa | Chấm 2 điểm đa giác rồi bấm `↶`, hoàn tác xóa vùng, bấm `↷`, mở menu `🗑️` | `↶` lùi điểm trước rồi mới lùi lịch sử (tối đa 50 bước) |
| **SPEN-01** | Giả lập S Pen (Note 10+) | Đổi preset `auto` -> `spen` -> `touch_pc`; bắn `PointerEvent` `pointerType: 'pen'`, `pressure: 0.72`, `buttons: 32` | Ở `spen`, `touch` chỉ kéo/zoom; `pen` hiện Air View hover, đọc lực nhấn trên `#spenTestPad`, nhận nút thân bút (`ortho90`/`erase`/`undo`) |
| **SAVE-01** | Lưu 3 tầng & HZN1 | Tạo checkpoint, xuất `.horizon.json`, encode/decode `HZN1:`, reload trang | Vùng, nét viết, ghi chú tiếng Việt UTF-8 và PDF trong IndexedDB khôi phục nguyên vẹn |
| **NOTE-01** | Ghi chú màu & Zalo | Sửa hạng mục/tổ đội/cao độ/trạng thái `Chờ nghiệm thu`/tiến độ `%`, gọi `buildZaloSummary()` | Tổng `m²` khớp tổng vùng từng màu, tiếng Việt đúng UTF-8 |
| **CLOUD-01** | Đồng bộ Supabase đa thiết bị | Chạy `SUPABASE_SETUP.sql`, kết nối `☁️ Cloud` trên máy A, tạo mã `HZC1:` dán sang máy B, vẽ vùng mới trên máy A và mở `💾 Lưu` trên máy B | Máy B tự nhận bản vẽ mới (badge `☁️`), bấm `Mở` tự tải PDF từ Storage + hiện đúng lớp màu & ghi chú; xóa bản vẽ đồng bộ xóa cả trên Cloud |
| **PRINT-03** | Xuất PDF Vector gốc 100% siêu nét | Nạp file PDF CAD gốc, vẽ 2 vùng màu (tô phẳng + hatch45), bấm `🖨️ In / PDF` (mặc định `✨ Vector gốc 100%`) -> `📄 Xuất file PDF`, mở file xuất ra và zoom 800% | Nét CAD mảnh và chữ kích thước sắc nét 100% y hệt file PDF gốc (không răng cưa/mờ JPEG), vùng màu Multiply xuyên nét rõ ràng, bảng chú thích tiếng Việt hiển thị chuẩn; tab Tách `📄 Xuất PDF` cũng xuất PDF Vector nhiều trang |
| **PRINT-02** | Xuất PDF / PNG trên iPhone (iOS Safari/Chrome/PWA) | Bấm `🖨️ In / PDF` -> `📄 Xuất file PDF` trên iPhone | Không bị chuyển tab sang trình xem PDF trắng; hiện hộp thoại `File đã sẵn sàng` với 3 nút: `📤 Lưu vào Tệp / Gửi Zalo` (mở iOS Share Sheet), `⬇️ Tải thẳng về máy` (`application/octet-stream` hiện hộp thoại Tải về), và `👁️ Xem trước (Tab mới)` |
| **PRINT-01** | Xuất PDF & In ở mục Vẽ | Bấm `🖨️ In / PDF` (hoặc `Ctrl+P`) trên tab Vẽ, đổi vùng xuất (`Toàn mặt bằng`/`Khung nhìn đang zoom`/`Khối H2`), khổ giấy (`Tự động`/`A4 Ngang`/`A3 Ngang`/`A4 Dọc`), bấm `📄 Xuất file PDF` và `🖨️ In trực tiếp` | Xem trước cập nhật đúng, file `.pdf` tải về mở được bằng trình đọc PDF chuẩn với đầy đủ lớp màu + bảng chú thích, hộp thoại In chỉ hiện bản vẽ không dính thanh công cụ |
| **SPLIT-01** | Tách lớp & xuất PNG | Mở tab `Tách`, đổi `splitPdfOpacity` (`0%`/`35%`/`100%`), đổi `Toàn mặt bằng` <-> `Cận cảnh Khối H2` | Đủ thẻ nền + từng lớp màu; xuất PNG kèm khung ghi chú khi bật checkbox; hatch đồng đều giữa preview `640 px` và ảnh `1800 px` |
| **PROG-01** | Tab Theo dõi tiến độ thi công | Mở tab `📊 Tiến độ`, bấm `🔄 Đồng bộ từ bản vẽ`, thêm hạng mục mới, đổi trạng thái (`Đang chờ` / `Đang làm` / `Chờ nghiệm thu` / `Đã hoàn thành` / `Tạm dừng`), kéo thanh `%`, lọc KPI, bấm `📋 Copy Zalo tiến độ` và `⬇️ Xuất CSV` | KPI đếm đúng từng trạng thái, đổi `Đã hoàn thành` tự nhảy `100%` & đồng bộ ngược về ghi chú lớp màu liên kết, dữ liệu lưu tách theo `pdfKey` trong `horizon_v2_docs` |
| **LABOR-01** | Tab Quản lý công nhật, Tăng ca OT & Hiệu suất | Mở tab `👷 Công nhật`, bấm `➕ Chấm công nhật`, nhập `4 thợ × 8h`, đơn giá `550,000 đ`, thêm Tăng ca `4 thợ × 2h` với hệ số tùy chỉnh `1.5×` (hoặc nhập tay `1.75`), KL `55 m²`, định mức `10 m²/công` rồi Lưu | Tự tính `5.00 công thực` (`4.00` thường + `1.00` OT thực), `5.50 công quy lương` (`1.50` công OT), năng suất `11.00 m²/công thực` (`110% · Vượt định mức`), tiền OT `825,000 đ`, tổng chi phí `3,025,000 đ`, đơn giá NC `55,000 đ/m²`, hiển thị badge `🌙 OT`, xuất Zalo & CSV 23 cột |
| **INK-01** | Viết tay + Nhập bàn phím trực tiếp | Chọn `✍️ Viết tay`, kiểm tra thanh nổi `#inkModeBar`, chuyển sang `⌨️ Bàn phím`, chọn `Cỡ lớn`, chạm bản vẽ để gõ ghi chú 2 dòng bằng `#inlineNoteEditor` rồi bấm `✓ Đặt chữ` (hoặc `Ctrl+Enter`), chạm lại ghi chú để sửa/xóa, chuyển lại `✍️ Bút vẽ` kéo 1 nét tay và xuất PDF Vector | Ghi chú đa dòng hiển thị đúng cỡ chữ trên bản vẽ và trong PDF Vector / HD, không bị dính phím tắt toàn cục khi gõ, chuyển về `✍️ Bút vẽ` vẫn viết S Pen / chuột bình thường |
| **PROG-02** | Nạp KH Ncons & Tính nhân công theo màu tổ đội | Mở tab `📊 Tiến độ`, bấm `📋 Nạp KH Ncons`, kiểm tra khối `#progManpowerWrap`, đổi tên tổ đội trong ghi chú lớp màu rồi đồng bộ lại | Nạp đủ 15 hạng mục riêng Ncons (đã bổ sung tháo CP phần còn lại khu 1–3 & 2–3), liên kết đúng `layerId` màu tổ đội, tính số thợ cần/ngày theo từng tổ màu (ca 8h & OT 10h) và cảnh báo đỏ các hạng mục gấp |
| **QC-01** | 7 lớp Nghiệm thu bật/tắt riêng & Ghim ảnh chụp lỗi | Bấm `📷 Nghiệm thu` -> `✅ Nạp 7 lớp Nghiệm thu`, chọn lớp `Thép chờ vách, cột`, dùng `📝 Ghim chữ` (hoặc `✍️ Viết tay → ⌨️ Bàn phím`) chạm lên vị trí lỗi, chọn `🔴 Cần xử lý`, đính kèm ảnh chụp, lưu lại, tắt mắt 👁️ của lớp đó rồi bật lại và mở `📷 Nghiệm thu` bấm `🎯 Tới vị trí` | Tắt lớp ẩn trọn vẹn cả vùng khoanh, nét vẽ và ghim lỗi kèm ảnh của lớp đó; trên bản vẽ hiện icon `🔴 ... 📷1`; bấm ảnh mở lightbox phóng to; `🎯 Tới vị trí` zoom đúng tọa độ lỗi; `📋 Copy Zalo QC` xuất báo cáo nhóm theo từng lớp |

## API kiểm thử tự động (`window.__HORIZON_DEBUG__`)

- `version` (`"2.0.33"`)
- `getState()`, `getMetrics()`, `getTransform()`
- `setTool(tool)`, `zoomFit()`, `zoomH2()`
- `importProjectObject(obj)`, `encodeBase64Utf8(str)`, `decodeBase64Utf8(code)`
- `buildZaloSummary()`, `setSpenSettings(patch)`
- `loadPdfArrayBuffer(arrayBuf, name)`, `resetAll()`

## Điểm lưu ý kỹ thuật cần rà trên thiết bị thật

- `renderVisibleHiResTile()` khi đổi `devicePixelRatio` hoặc pan/pinch liên tục trên iOS Safari thật.
- Ứng dụng dùng `window.prompt` (5 chỗ) và `window.confirm` (3 chỗ); một số WebView có thể chặn hộp thoại gốc — cân nhắc đổi sang modal nội bộ nếu gặp lỗi.
- `encodeBase64Utf8()` dùng `btoa()` trên chuỗi byte UTF-8; kiểm tra thêm hiệu năng/bộ nhớ nếu dự án có rất nhiều nét vẽ `ink`.
- Trên Android (Samsung Galaxy Note 10+), nên kiểm tra trực tiếp bằng Chrome hoặc Samsung Internet thay vì khung xem trong ứng dụng khác.


## Kiểm thử v2.0.18 — Chấm công ảnh Vào ca / Tan ca & Danh bạ CN
- [ ] Mở tab `👷 Công nhật` → `👥 Danh bạ CN`: thêm mới công nhân kèm ảnh chân dung, thử dán nhập nhanh nhiều dòng.
- [ ] Bấm `📷 Chấm công ảnh`: tải ảnh chụp cả tổ vào **🌅 Ảnh Vào ca**, kéo khung quanh 2–3 người (hoặc bấm `✨ Tự tách khuôn mặt`), ghép tên từ danh bạ hoặc bấm `➕ Lưu người này vào Danh bạ`, bấm `✅ Áp vào bảng chấm công ngày`.
- [ ] Chuyển sang **🌇 Ảnh Tan ca**, tải ảnh tan ca, tách người và áp vào bảng chấm công → kiểm tra giờ thường & giờ OT tự tính.
- [ ] Kiểm tra phóng to ảnh khi bấm vào ảnh tổ / ảnh tách / ảnh chân dung, thử nút chấm nhanh `✓ 8h`, `½ 4h`, `🌙 +2h`, `✕`.
- [ ] Bấm `🔄 Đẩy sang phiếu năng suất`, `📋 Copy Zalo chấm công` và `⬇️ CSV chi tiết`.


## Kiểm thử v2.0.19 — Bảng tổng hợp chấm công theo tháng
- [ ] Trong tab `👷 Công nhật`, bấm `📅 Tổng hợp tháng` (hoặc `📅 Bảng tháng` trên bảng chấm công): kiểm tra KPI tháng và ma trận 31 ngày.
- [ ] Đổi tháng (`◀`/`▶`), lọc tổ đội, chuyển chế độ hiển thị `Công quy lương` ↔ `Giờ thường + Giờ OT`.
- [ ] Bấm vào một ô ngày bất kỳ trong bảng tháng → xác nhận đóng modal và chuyển đúng sang bảng chấm công chi tiết ngày đó.
- [ ] Thử `📋 Copy Zalo bảng tháng` và `⬇️ Xuất CSV bảng lương tháng`.


## Kiểm thử v2.0.20 — Phân quyền, Punch-list PDF, Watermark & Tạm ứng/Thực lĩnh
- [ ] Bấm nút vai trò (`👑 Chỉ huy trưởng`) góc trên phải: chuyển qua từng vai trò (KTTC, QA/QC, Nhân sự, QS, Chỉ xem) và kiểm tra các nút bị khóa đúng ma trận phân quyền.
- [ ] Thử đặt mã PIN bảo vệ, chuyển sang Chỉ xem rồi chuyển lại Admin → xác nhận hỏi đúng mã PIN.
- [ ] Tải ảnh cả tổ trong `📷 Chấm công ảnh` với tùy chọn `🕒 Đóng dấu ngày/giờ lên ảnh` → kiểm tra góc dưới phải ảnh có watermark.
- [ ] Bấm `🔓 Chốt khóa ngày` trên bảng chấm công ngày → xác nhận khóa sửa giờ/nút chấm nhanh.
- [ ] Mở `📅 Tổng hợp tháng` → nhập Tạm ứng & Thưởng/Phạt → kiểm tra cột Thực lĩnh, KPI và xuất CSV.
- [ ] Tạo ghim lỗi QC kèm ảnh, đổi nhãn `TRƯỚC` / `SAU` → mở `📷 Nghiệm thu` → bấm `🖨️ Biên bản Punch-list PDF`.
- [ ] Bấm `📖 Hướng dẫn` trên thanh công cụ → chuyển qua 5 tab hướng dẫn.


## Kiểm thử v2.0.21 — Bộ 58 định mức nền móng & sàn hầm (TT 38/2026/TT-BXD)
- [ ] Mở tab `👷 Công nhật` → `📘 Bảng định mức`: kiểm tra tiêu đề `TT 38/2026/TT-BXD`, bộ lọc 8 nhóm công tác (tổng 58 định mức).
- [ ] Lọc nhóm `2. Cốt thép Đài móng & Móng bè` và `3. Cốt thép Sàn hầm, Dầm & Cột/Vách`, bấm `➕ Chấm công` trên các mục có đơn vị `kg`, `mối`, `lỗ`, `cái` → kiểm tra nạp đúng đơn vị và định mức.


## Kiểm thử v2.0.22 — Chấm công Tổ công nhật tuyển ngoài
- [ ] Trong tab `👷 Công nhật`, bấm `🚌 Tổ tuyển ngoài` → tải ảnh **🌅 Vào ca**, chấm 3 Thợ (`🔵`) + 2 Phụ (`🟠`) → kiểm tra tự điền `3 Thợ`, `2 Phụ`.
- [ ] Chuyển sang **🌇 Ảnh Tan ca**, tải ảnh tan ca, chấm đếm người → kiểm tra quân số tan ca tự cập nhật.
- [ ] Đổi giờ vào `07:00` – ra `19:00` (nghỉ trưa `1h`) → kiểm tra tự tính `11 tiếng` (`8h thường + 3h OT`), tổng giờ công tổ và thành tiền Thợ/Phụ.
- [ ] Lưu và kiểm tra thẻ hiển thị trên `#externalCrewBoard`, bấm `🔄 Năng suất`, `📋 Copy Zalo tổ ngoài`, `⬇️ CSV tổ ngoài`.


## Kiểm thử v2.0.33 — Chế độ Làm nổi bật Lớp & Cấu kiện trên PDF
- [ ] Nạp bản vẽ PDF vector `H-SS4-04-001`, nạp 7 lớp Nghiệm thu → bấm vào tab lớp `Thép chờ vách, cột` hoặc `Hố H1/H2`.
- [ ] Xác nhận thanh `#layerFocusBar` xuất hiện, các lớp khác mờ xuống 14%, các ký hiệu vách/cột hoặc H1/H2 trên PDF được khoanh sáng.
- [ ] Bấm `◀` / `▶` và `🎯 Xem hết` để kiểm tra zoom mượt giữa các cấu kiện; bấm trực tiếp vào một khung sáng để mở ô ghi chú điền sẵn `[Tên cấu kiện]`.
- [ ] Thử nút `🔍 Từ khóa` nhập từ khóa riêng và nút `✕` / `🔦 Nổi bật` để tắt.
