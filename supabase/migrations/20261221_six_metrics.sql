-- Thêm độ đục, TDS, khoảng cách. Cảm biến hỏng thì để trống, không chặn cả bản ghi.
alter table public.sensor_readings
  add column turbidity_ntu real check (turbidity_ntu >= 0),
  add column tds_ppm real check (tds_ppm >= 0),
  add column distance_cm real check (distance_cm >= 0),
  alter column temp_c drop not null,
  alter column ph drop not null,
  alter column flow_lpm drop not null,
  drop constraint sensor_readings_ai_label_check,
  add constraint sensor_readings_ai_label_check check (
    ai_label in ('safe', 'acid', 'alkaline', 'turbid', 'high_tds', 'clog', 'low_water')
  );

-- Ngưỡng cảnh báo và kích thước bể, luôn chỉ có một dòng
create table public.station_settings (
  id smallint primary key default 1 check (id = 1),
  ph_min real not null default 6.5,
  ph_max real not null default 8.5,
  turbidity_max real not null default 2,
  tds_max real not null default 1000,
  flow_min real not null default 0.3,
  level_min_pct real not null default 20,
  distance_empty_cm real not null default 25, -- cảm biến tới đáy bể
  distance_full_cm real not null default 5,   -- cảm biến tới mặt nước khi bể đầy
  updated_at timestamptz not null default now(),
  check (ph_min < ph_max),
  check (distance_full_cm < distance_empty_cm)
);
insert into public.station_settings default values;
alter table public.station_settings enable row level security;
revoke all on public.station_settings from anon, authenticated;
grant select on public.station_settings to anon, authenticated;
grant all on public.station_settings to service_role;
create policy "Ai cũng xem được cài đặt" on public.station_settings
  for select to anon, authenticated using (true);

-- Trung bình theo ô thời gian cho biểu đồ dài, đủ 6 thông số
drop function public.readings_series(text);
create function public.readings_series(p_range text)
returns table (
  t timestamptz, ph real, temp_c real, flow_lpm real,
  turbidity_ntu real, tds_ppm real, distance_cm real
)
language sql stable security invoker set search_path = ''
as $$
  with cfg as (
    select
      case p_range when '24h' then interval '24 hours' when '7d' then interval '7 days' end as span,
      case p_range when '24h' then interval '5 minutes' when '7d' then interval '30 minutes' end as bucket
  )
  select date_bin(cfg.bucket, r.created_at, timestamptz '2000-01-01 00:00:00+00') as t,
         avg(r.ph)::real, avg(r.temp_c)::real, avg(r.flow_lpm)::real,
         avg(r.turbidity_ntu)::real, avg(r.tds_ppm)::real, avg(r.distance_cm)::real
  from public.sensor_readings r cross join cfg
  where r.created_at > now() - cfg.span
  group by 1
  order by 1
$$;

-- Các lần vượt ngưỡng trong 7 ngày. Hai lần cách nhau dưới 1 phút được gộp làm một.
create function public.alert_events()
returns table (
  metric text, started_at timestamptz, ended_at timestamptz, min_value real, max_value real
)
language sql stable security invoker set search_path = ''
as $$
  with latest as (
    select max(created_at) as at from public.sensor_readings
  ),
  bad as (
    select r.created_at, v.metric, v.value
    from public.sensor_readings r
    cross join public.station_settings s
    cross join lateral (
      -- greatest/least bỏ qua null nên phải tự chặn khi cảm biến hỏng
      select case when r.distance_cm is not null then greatest(0, least(100,
        (s.distance_empty_cm - r.distance_cm) / (s.distance_empty_cm - s.distance_full_cm) * 100
      ))::real end as pct
    ) l
    cross join lateral (values
      ('ph', r.ph, r.ph < s.ph_min or r.ph > s.ph_max),
      ('turbidity_ntu', r.turbidity_ntu, r.turbidity_ntu > s.turbidity_max),
      ('tds_ppm', r.tds_ppm, r.tds_ppm > s.tds_max),
      ('flow_lpm', r.flow_lpm, r.ai_label = 'clog' or (r.pump_state and r.flow_lpm < s.flow_min)),
      ('level_pct', l.pct, l.pct < s.level_min_pct)
    ) v (metric, value, is_bad)
    where r.created_at > now() - interval '7 days' and v.is_bad
  ),
  marked as (
    select *, case when b.created_at - lag(b.created_at) over (
      partition by b.metric order by b.created_at
    ) > interval '1 minute' then 1 else 0 end as is_break
    from bad b
  ),
  grouped as (
    select *, sum(m.is_break) over (partition by m.metric order by m.created_at) as grp
    from marked m
  )
  select g.metric, min(g.created_at),
         -- null nghĩa là bản ghi mới nhất vẫn còn vượt ngưỡng
         case when max(g.created_at) < (select at from latest) then max(g.created_at) end,
         min(g.value), max(g.value)
  from grouped g
  group by g.metric, g.grp
  order by 2 desc
  limit 100
$$;

revoke all on function public.readings_series(text), public.alert_events() from public;
grant execute on function public.readings_series(text), public.alert_events() to anon, authenticated, service_role;
