-- =============================================================================
-- Real Dhaka weather for the city (step 2 of the live sky)
--
-- The `weather` Edge Function fetches MET Norway's Locationforecast for Dhaka
-- (respecting its Expires / If-Modified-Since caching), reduces it to a small
-- summary and stores it here through record_weather(). pg_cron wakes it every
-- 15 minutes. Visitors read the summary with get_weather(); nobody's browser
-- talks to the weather service.
-- Data: MET Norway (CC BY 4.0), credited on the site.
-- =============================================================================

create table if not exists public.weather_state (
  id             smallint primary key default 1 check (id = 1),
  kind           text not null default 'clear'
                 check (kind in ('clear', 'partly', 'cloudy', 'fog', 'rain', 'thunder')),
  rain           real not null default 0 check (rain between 0 and 1),     -- 0 none … 1 heavy
  cover          real not null default 0 check (cover between 0 and 1),    -- cloud cover
  symbol         text,                                                      -- MET symbol_code
  temperature_c  real,
  wind_ms        real,
  precip_mm      real,                                                      -- next hour
  valid_at       timestamptz,                                               -- forecast time step
  last_rain_at   timestamptz,                                               -- for wet streets after rain
  fetched_at     timestamptz,
  expires_at     timestamptz,                                               -- MET Expires header
  last_modified  text                                                       -- MET Last-Modified header
);
insert into public.weather_state (id) values (1) on conflict (id) do nothing;
alter table public.weather_state enable row level security;
revoke all on public.weather_state from anon, authenticated;

-- what visitors need (no caching headers)
create or replace function public.get_weather() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'kind', kind, 'rain', rain, 'cover', cover, 'symbol', symbol,
    'temperature_c', temperature_c, 'wind_ms', wind_ms, 'precip_mm', precip_mm,
    'valid_at', valid_at, 'last_rain_at', last_rain_at, 'fetched_at', fetched_at,
    'server_now', now()
  ) from public.weather_state where id = 1;
$$;

-- service_role only: what the Edge Function needs before / after a fetch
create or replace function public.weather_fetch_state() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('expires_at', expires_at, 'last_modified', last_modified, 'fetched_at', fetched_at)
    from public.weather_state where id = 1;
$$;

create or replace function public.record_weather(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  update public.weather_state set
    kind          = coalesce(p->>'kind', kind),
    rain          = coalesce((p->>'rain')::real, rain),
    cover         = coalesce((p->>'cover')::real, cover),
    symbol        = coalesce(p->>'symbol', symbol),
    temperature_c = coalesce((p->>'temperature_c')::real, temperature_c),
    wind_ms       = coalesce((p->>'wind_ms')::real, wind_ms),
    precip_mm     = coalesce((p->>'precip_mm')::real, precip_mm),
    valid_at      = coalesce((p->>'valid_at')::timestamptz, valid_at),
    last_rain_at  = case when coalesce((p->>'rain')::real, 0) > 0 then now() else last_rain_at end,
    fetched_at    = now(),
    expires_at    = coalesce((p->>'expires_at')::timestamptz, expires_at),
    last_modified = coalesce(p->>'last_modified', last_modified)
  where id = 1;
  return public.get_weather();
end $$;

revoke execute on function public.get_weather() from public;
revoke execute on function public.weather_fetch_state() from public, anon, authenticated;
revoke execute on function public.record_weather(jsonb) from public, anon, authenticated;
grant execute on function public.get_weather() to anon, authenticated, service_role;
grant execute on function public.weather_fetch_state() to service_role;
grant execute on function public.record_weather(jsonb) to service_role;
grant all on public.weather_state to service_role;

-- every 15 minutes (the function itself skips the request while MET's data
-- has not expired). Same Vault secrets as the cleanup job.
do $outer$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron')
     or not exists (select 1 from pg_available_extensions where name = 'pg_net') then
    raise notice 'pg_cron / pg_net not available: weather schedule not installed';
    return;
  end if;
  create extension if not exists pg_cron;
  create extension if not exists pg_net with schema extensions;
  perform cron.unschedule(jobid) from cron.job where jobname = 'viceboard-weather';
  perform cron.schedule(
    'viceboard-weather',
    '*/15 * * * *',
    $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/weather',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cleanup-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cleanup_secret')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 30000
      );
    $job$
  );
end
$outer$;
