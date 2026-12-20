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
