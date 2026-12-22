-- Nhãn AI 4 loại do ESP32 gửi lên, và nhật ký cảnh báo Telegram.

-- Giữ 7 nhãn cũ (website tự phân loại khi trạm chưa gửi nhãn AI) và thêm 4 nhãn của mô hình.
alter table public.sensor_readings
  drop constraint sensor_readings_ai_label_check,
  add constraint sensor_readings_ai_label_check check (
    ai_label in (
      'safe', 'acid', 'alkaline', 'turbid', 'high_tds', 'clog', 'low_water',
      'drinkable', 'domestic', 'irrigation', 'polluted'
    )
  );

-- Mỗi dòng là một lần website gửi (hoặc thử gửi) tin Telegram.
-- Dòng mới nhất cũng là trạng thái cảnh báo hiện tại, để không gửi lặp khi nhãn chưa đổi.
create table public.telegram_alerts (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  label text not null check (label in ('drinkable', 'domestic', 'irrigation', 'polluted')),
  prev_label text check (prev_label in ('drinkable', 'domestic', 'irrigation', 'polluted')),
  kind text not null check (kind in ('alert', 'recovery')),
  sent boolean not null,
  error text
);
create index telegram_alerts_created_at_idx on public.telegram_alerts (created_at desc);

alter table public.telegram_alerts enable row level security;
revoke all on public.telegram_alerts from anon, authenticated;
grant select on public.telegram_alerts to anon, authenticated;
grant all on public.telegram_alerts to service_role;
create policy "Ai cũng xem được lịch sử cảnh báo" on public.telegram_alerts
  for select to anon, authenticated using (true);

alter publication supabase_realtime add table public.telegram_alerts;
