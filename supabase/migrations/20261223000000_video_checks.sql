-- Phase 5b: server-measured video properties and a bitrate ceiling.
alter table public.app_settings
  add column if not exists max_video_kbps integer not null default 4000
    check (max_video_kbps between 500 and 20000);

alter table public.advertisements
  add column if not exists media_codec text,
  add column if not exists media_kbps integer check (media_kbps is null or media_kbps >= 0),
  add column if not exists media_optimized boolean not null default false;

grant select (media_codec, media_kbps, media_optimized) on public.advertisements to authenticated;

create or replace function public.get_public_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'price_bdt', price_bdt,
    'payment_mode', payment_mode,
    'bkash_number', bkash_number,
    'bkash_account_type', bkash_account_type,
    'max_image_mb', max_image_mb,
    'max_video_mb', max_video_mb,
    'max_video_seconds', max_video_seconds,
    'min_video_seconds', min_video_seconds,
    'max_video_kbps', max_video_kbps,
    'default_info_seconds', default_info_seconds,
    'submissions_open', submissions_open,
    'stale_upload_hours', stale_upload_hours,
    'unpaid_days', unpaid_days,
    'file_retention_days', file_retention_days
  ) from public.app_settings where id = 1;
$$;

create or replace function public.admin_update_settings(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_admin();
  update public.app_settings set
    payment_mode         = coalesce(p->>'payment_mode', payment_mode),
    bkash_number         = case when p ? 'bkash_number' then nullif(p->>'bkash_number', '') else bkash_number end,
    bkash_account_type   = coalesce(p->>'bkash_account_type', bkash_account_type),
    max_image_mb         = coalesce((p->>'max_image_mb')::numeric, max_image_mb),
    max_video_mb         = coalesce((p->>'max_video_mb')::numeric, max_video_mb),
    max_video_seconds    = coalesce((p->>'max_video_seconds')::int, max_video_seconds),
    min_video_seconds    = coalesce((p->>'min_video_seconds')::int, min_video_seconds),
    max_video_kbps       = coalesce((p->>'max_video_kbps')::int, max_video_kbps),
    default_info_seconds = coalesce((p->>'default_info_seconds')::int, default_info_seconds),
    submissions_open     = coalesce((p->>'submissions_open')::boolean, submissions_open),
    stale_upload_hours   = coalesce((p->>'stale_upload_hours')::int, stale_upload_hours),
    unpaid_days          = coalesce((p->>'unpaid_days')::int, unpaid_days),
    file_retention_days  = coalesce((p->>'file_retention_days')::int, file_retention_days),
    updated_at           = now()
  where id = 1;
  insert into public.audit_log (actor, action, details) values (auth.uid(), 'settings.updated', p);
  return public.get_public_settings();
end $$;

grant execute on function public.get_public_settings() to anon, authenticated;
grant execute on function public.admin_update_settings(jsonb) to authenticated;
