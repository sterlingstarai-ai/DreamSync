-- Server-owned AI quota and metadata. No dream content is persisted here.
create table if not exists public.ai_rate_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  minute_start timestamptz not null default now(),
  minute_count integer not null default 0 check (minute_count >= 0),
  day_start timestamptz not null default now(),
  day_count integer not null default 0 check (day_count >= 0)
);
alter table public.ai_rate_limits enable row level security;
revoke all on public.ai_rate_limits from public, anon, authenticated, service_role;
-- Quota writes are exposed only through the definer function below.

create table if not exists public.ai_audit_logs (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null check (action in ('analyzeDream', 'generateForecast')),
  content_length integer not null check (content_length >= 0),
  content_hash text not null check (content_hash ~ '^[a-f0-9]{16}$'),
  latency_ms integer not null check (latency_ms >= 0),
  success boolean not null,
  error_code text,
  created_at timestamptz not null default now()
);
create index if not exists ai_audit_logs_user_created_at on public.ai_audit_logs (user_id, created_at desc);
alter table public.ai_audit_logs enable row level security;
revoke all on public.ai_audit_logs from public, anon, authenticated, service_role;
grant insert on public.ai_audit_logs to service_role;
revoke all on sequence public.ai_audit_logs_id_seq from public, anon, authenticated, service_role;
grant usage on sequence public.ai_audit_logs_id_seq to service_role;

create or replace function public.consume_ai_quota(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  bucket public.ai_rate_limits%rowtype;
  current_time_value timestamptz := clock_timestamp();
  is_allowed boolean;
begin
  insert into public.ai_rate_limits (user_id, minute_start, day_start)
  values (p_user_id, current_time_value, current_time_value)
  on conflict (user_id) do nothing;

  -- Row lock serializes concurrent requests across all function instances.
  select * into bucket from public.ai_rate_limits where user_id = p_user_id for update;
  current_time_value := clock_timestamp();
  if current_time_value >= bucket.minute_start + interval '1 minute' then
    bucket.minute_start := current_time_value;
    bucket.minute_count := 0;
  end if;
  if current_time_value >= bucket.day_start + interval '1 day' then
    bucket.day_start := current_time_value;
    bucket.day_count := 0;
  end if;
  is_allowed := bucket.minute_count < 10 and bucket.day_count < 100;
  if is_allowed then
    bucket.minute_count := bucket.minute_count + 1;
    bucket.day_count := bucket.day_count + 1;
  end if;
  update public.ai_rate_limits set
    minute_start = bucket.minute_start, minute_count = bucket.minute_count,
    day_start = bucket.day_start, day_count = bucket.day_count
  where user_id = p_user_id;
  return jsonb_build_object(
    'allowed', is_allowed,
    'remaining', jsonb_build_object('minute', greatest(0, 10 - bucket.minute_count), 'day', greatest(0, 100 - bucket.day_count)),
    'resetAt', jsonb_build_object('minute', bucket.minute_start + interval '1 minute', 'day', bucket.day_start + interval '1 day')
  );
end;
$$;
revoke all on function public.consume_ai_quota(uuid) from public, anon, authenticated;
grant execute on function public.consume_ai_quota(uuid) to service_role;
