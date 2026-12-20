# Dashboard trạm quan trắc nước AI

Chạy thử:

    npm install
    npm run dev

- `/`: số liệu thật từ Supabase. Cần file `.env.local`, xem mẫu trong `.env.example`.
- `/demo`: trạm giả lập trong trình duyệt, không cần mạng hay phần cứng.

Cấu trúc cơ sở dữ liệu nằm trong `../supabase/migrations`.

- Ngưỡng cảnh báo: bảng `station_settings` trên Supabase. Trang `/demo` dùng giá trị trong `src/lib/config.ts`
- Màu sắc: `src/app/globals.css`
- Trang Tổng quan: `src/components/Overview.tsx`

## Nhận dữ liệu từ ESP32

`POST /api/ingest`, kèm header `Authorization: Bearer <DEVICE_TOKEN>`:

    {
      "ph": 7.21, "temp_c": 26.4, "flow_lpm": 2.1,
      "distance_cm": 11.5, "turbidity_ntu": 1.2, "tds_ppm": 258,
      "total_l": 12.3, "pump_state": true, "relay2_state": false
    }

- Cảm biến không đọc được thì gửi `null`.
- `ai_label`, `ai_confidence` không bắt buộc. Thiếu `ai_label` thì website phân loại theo ngưỡng.
- Trả về `control` (lệnh bơm, cảnh báo) và `settings` (ngưỡng) để trạm làm theo.

Thử khi chưa có phần cứng: `npm run esp32`, thêm `-- --local` để gửi tới máy mình.
