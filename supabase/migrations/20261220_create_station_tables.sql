-- Từng lần đo do trạm gửi lên
create table public.sensor_readings (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  temp_c real not null check (temp_c between -55 and 125),
  ph real not null check (ph between 0 and 14),
  flow_lpm real not null check (flow_lpm >= 0),
  total_l real not null check (total_l >= 0),
  ai_label text not null check (ai_label in ('safe', 'acid', 'alkaline', 'clog')),
  ai_confidence real check (ai_confidence between 0 and 100),
  pump_state boolean not null,
  relay2_state boolean not null
);
create index sensor_readings_created_at_idx on public.sensor_readings (created_at desc);

-- Lệnh từ web, luôn chỉ có một dòng
create table public.device_control (
  id smallint primary key default 1 check (id = 1),
  mode text not null default 'auto' check (mode in ('auto', 'manual')),
  relay1_target boolean not null default true,
  relay2_target boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.device_control default values;

-- Ai cũng xem được, không ai ghi được từ trình duyệt
alter table public.sensor_readings enable row level security;
alter table public.device_control enable row level security;
revoke all on public.sensor_readings, public.device_control from anon, authenticated;
grant select on public.sensor_readings, public.device_control to anon, authenticated;
grant all on public.sensor_readings, public.device_control to service_role;
create policy "Ai cũng xem được số liệu" on public.sensor_readings
  for select to anon, authenticated using (true);
create policy "Ai cũng xem được lệnh hiện tại" on public.device_control
  for select to anon, authenticated using (true);

-- Trung bình theo ô thời gian cho biểu đồ dài
create function public.readings_series(p_range text)
returns table (t timestamptz, ph real, temp_c real, flow_lpm real)
language sql stable security invoker set search_path = ''
as $$
  with cfg as (
    select
      case p_range when '24h' then interval '24 hours' when '7d' then interval '7 days' end as span,
      case p_range when '24h' then interval '5 minutes' when '7d' then interval '30 minutes' end as bucket
  )
  select date_bin(cfg.bucket, r.created_at, timestamptz '2000-01-01 00:00:00+00') as t,
         avg(r.ph)::real, avg(r.temp_c)::real, avg(r.flow_lpm)::real
  from public.sensor_readings r cross join cfg
  where r.created_at > now() - cfg.span
  group by 1
  order by 1
$$;
revoke all on function public.readings_series(text) from public;
grant execute on function public.readings_series(text) to anon, authenticated, service_role;

-- Đẩy thay đổi tới web ngay lập tức
alter publication supabase_realtime add table public.sensor_readings, public.device_control;
