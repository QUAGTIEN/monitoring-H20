# Dashboard trạm quan trắc nước AI

Chạy thử:

    npm install
    npm run dev

- `/`: số liệu thật từ Supabase. Cần file `.env.local`, xem mẫu trong `.env.example`.
- `/demo`: trạm giả lập trong trình duyệt, không cần mạng hay phần cứng.

Cấu trúc cơ sở dữ liệu nằm trong `../supabase/migrations`.

- Ngưỡng pH, lưu lượng, thời gian báo mất kết nối: `src/lib/config.ts`
- Màu sắc: `src/app/globals.css`
- Bố cục trang: `src/components/Dashboard.tsx`
