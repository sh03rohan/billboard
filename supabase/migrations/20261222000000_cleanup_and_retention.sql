-- =============================================================================
-- Phase 5a: retention settings + automatic cleanup of stale submissions/files
--
-- The `cleanup` Edge Function (called hourly by pg_cron, see the schedule
-- migration) asks cleanup_candidates() what to do, deletes the storage files
-- through the Storage API, then records the result with apply_cleanup().
-- Both functions are executable by service_role only.
-- =============================================================================

alter table public.app_settings
  add column if not exists stale_upload_hours  integer not null default 24
    check (stale_upload_hours between 1 and 168),
  add column if not exists unpaid_days         integer not null default 7
    check (unpaid_days between 1 and 90),
  add column if not exists file_retention_days integer not null default 30
    check (file_retention_days between 1 and 365);

alter table public.advertisements
  add column if not exists files_purged_at timestamptz;

-- moderation time is the best "left the billboard" timestamp we have for
-- superseded ads; record it explicitly from now on
alter table public.advertisements
  add column if not exists superseded_at timestamptz;

create or replace function public.mark_superseded_at() returns trigger
language plpgsql as $$
begin
  if new.status = 'superseded' and old.status is distinct from 'superseded' then
    new.superseded_at := now();
  end if;
  return new;
end $$;
drop trigger if exists advertisements_superseded_at on public.advertisements;
create trigger advertisements_superseded_at before update on public.advertisements
  for each row execute function public.mark_superseded_at();

-- what the cleanup run should do right now --------------------------------
--   delete_row   : abandoned submission (unfinished upload / never paid);
--                  row, payments and all files are removed
--   purge_files  : finished history (rejected / superseded / removed) past the
--                  retention period; files are removed, the row is kept
create or replace function public.cleanup_candidates()
returns table (action text, advertisement_id uuid, status public.ad_status, reference_code text, age_hours numeric)
language sql stable security definer set search_path = public as $$
  with s as (select * from public.app_settings where id = 1)
  select 'delete_row', a.id, a.status, a.reference_code,
         round(extract(epoch from now() - a.created_at) / 3600, 1)
    from public.advertisements a, s
   where a.status = 'awaiting_media'
     and a.created_at < now() - make_interval(hours => s.stale_upload_hours)
  union all
  select 'delete_row', a.id, a.status, a.reference_code,
         round(extract(epoch from now() - a.created_at) / 3600, 1)
    from public.advertisements a, s
   where a.status = 'pending_payment'
     and a.created_at < now() - make_interval(days => s.unpaid_days)
     and not exists (select 1 from public.payments p
                      where p.advertisement_id = a.id and p.payment_status = 'verified')
  union all
  select 'purge_files', a.id, a.status, a.reference_code,
         round(extract(epoch from now() - coalesce(a.superseded_at, a.moderated_at, a.updated_at)) / 3600, 1)
    from public.advertisements a, s
   where a.status in ('rejected', 'superseded', 'removed')
     and a.files_purged_at is null
     and coalesce(a.superseded_at, a.moderated_at, a.updated_at) < now() - make_interval(days => s.file_retention_days);
$$;

-- record what the Edge Function did (after its storage deletions succeeded)
create or replace function public.apply_cleanup(p_delete uuid[], p_purged uuid[])
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_deleted int := 0; v_purged int := 0;
begin
  -- re-check the conditions so a row that changed meanwhile (e.g. was paid) is never deleted
  with d as (
    delete from public.advertisements a
     where a.id = any(coalesce(p_delete, '{}'))
       and a.id in (select c.advertisement_id from public.cleanup_candidates() c where c.action = 'delete_row')
    returning a.id, a.reference_code, a.status
  ), logged as (
    insert into public.audit_log (action, target_id, details)
    select 'cleanup.deleted', d.id, jsonb_build_object('reference', d.reference_code, 'status', d.status) from d
    returning 1
  )
  select count(*) into v_deleted from logged;

  with u as (
    update public.advertisements a set files_purged_at = now()
     where a.id = any(coalesce(p_purged, '{}'))
       and a.status in ('rejected', 'superseded', 'removed')
       and a.files_purged_at is null
    returning a.id, a.reference_code
  ), logged as (
    insert into public.audit_log (action, target_id, details)
    select 'cleanup.files_purged', u.id, jsonb_build_object('reference', u.reference_code) from u
    returning 1
  )
  select count(*) into v_purged from logged;

  return jsonb_build_object('deleted', v_deleted, 'purged', v_purged);
end $$;

-- settings RPCs learn the new fields ------------------------------------------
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

-- column privileges for admins (the API role list is explicit)
grant select (files_purged_at, superseded_at) on public.advertisements to authenticated;

-- function privileges
revoke execute on function public.cleanup_candidates() from public, anon, authenticated;
revoke execute on function public.apply_cleanup(uuid[], uuid[]) from public, anon, authenticated;
revoke execute on function public.mark_superseded_at() from public, anon, authenticated;
grant execute on function public.cleanup_candidates() to service_role;
grant execute on function public.apply_cleanup(uuid[], uuid[]) to service_role;
grant execute on function public.get_public_settings() to anon, authenticated;
grant execute on function public.admin_update_settings(jsonb) to authenticated;
