-- Visitor accounts (Google): an optional sign-in before publishing, a limit per
-- account instead of per browser, and "My submissions" on every device.

alter table public.app_settings
  add column if not exists login_required boolean not null default false,
  -- public by design: the browser needs it to show Google's button
  add column if not exists google_client_id text;
alter table public.app_settings drop constraint if exists google_client_id_format;
alter table public.app_settings add constraint google_client_id_format
  check (google_client_id is null or google_client_id ~ '^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$');
-- without a client ID nobody could sign in, so nobody could publish
alter table public.app_settings drop constraint if exists login_needs_google;
alter table public.app_settings add constraint login_needs_google check (not login_required or google_client_id is not null);

alter table public.advertisements
  add column if not exists user_id uuid references auth.users (id) on delete set null;
create index if not exists advertisements_user on public.advertisements (user_id, created_at desc) where user_id is not null;

create or replace function public.get_public_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'price_bdt', price_bdt,
    'payment_mode', payment_mode,
    'payments_enabled', payments_enabled,
    'review_all_free', review_all_free,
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
  ) || jsonb_build_object(
    'billboard_mode', billboard_mode,
    'rotation_image_seconds', rotation_image_seconds,
    'rotation_video_seconds', rotation_video_seconds,
    'rotation_hours', rotation_hours,
    'rotation_max_per_person', rotation_max_per_person,
    'login_required', login_required,
    'google_client_id', google_client_id
  ) from public.app_settings where id = 1;
$$;

create or replace function public.admin_update_settings(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare o public.app_settings; n public.app_settings;
begin
  perform public.assert_admin();
  perform 1 from public.billboard_state where id = 1 for update;
  select * into o from public.app_settings where id = 1;
  update public.app_settings set
    payment_mode         = coalesce(p->>'payment_mode', payment_mode),
    payments_enabled     = coalesce((p->>'payments_enabled')::boolean, payments_enabled),
    review_all_free      = coalesce((p->>'review_all_free')::boolean, review_all_free),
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
    rotation_image_seconds  = coalesce((p->>'rotation_image_seconds')::int, rotation_image_seconds),
    rotation_video_seconds  = coalesce((p->>'rotation_video_seconds')::int, rotation_video_seconds),
    rotation_hours          = coalesce((p->>'rotation_hours')::int, rotation_hours),
    rotation_max_per_person = coalesce((p->>'rotation_max_per_person')::int, rotation_max_per_person),
    google_client_id        = case when p ? 'google_client_id' then nullif(btrim(p->>'google_client_id'), '') else google_client_id end,
    login_required          = coalesce((p->>'login_required')::boolean, login_required),
    updated_at           = now()
  where id = 1 returning * into n;
  if n.billboard_mode = 'rotation'
     and (o.rotation_image_seconds, o.rotation_video_seconds) is distinct from (n.rotation_image_seconds, n.rotation_video_seconds) then
    perform public.rotation_rebuild();
    update public.billboard_state set version = version + 1 where id = 1;
  end if;
  insert into public.audit_log (actor, action, details) values (auth.uid(), 'settings.updated', p);
  return public.get_public_settings();
end $$;

-- one ad as its owner sees it ---------------------------------------------------------
create or replace function public.ad_status_json(a public.advertisements) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p public.payments;
begin
  select * into p from public.payments where advertisement_id = a.id order by created_at desc limit 1;
  return jsonb_build_object(
    'id', a.id,
    'title', a.title,
    'status', a.status,
    'reference_code', a.reference_code,
    'free', a.free_submission,
    -- categories + fields only; the matched words stay with the admins
    'review_reasons', case when a.status in ('pending_payment', 'pending_review')
                           then (select coalesce(jsonb_agg(jsonb_build_object('category', r->>'category', 'field', r->>'field')), '[]'::jsonb)
                                   from jsonb_array_elements(a.review_reasons) r)
                           else '[]'::jsonb end,
    'moderation_note', case when a.status in ('rejected', 'removed') then a.moderation_note else null end,
    'created_at', a.created_at,
    'published_at', a.published_at,
    -- in the rotation line until this time
    'until', case when a.status = 'published' then a.slot_expires_at end,
    -- rotation is switched off for now; the ad keeps its remaining time
    'paused', a.status = 'published' and a.slot_remaining is not null
              and a.id is distinct from (select active_advertisement_id from public.billboard_state where id = 1),
    -- it left because its time was over, not because a newer ad replaced it
    'time_over', a.status = 'superseded' and a.slot_expires_at is not null,
    -- what was on the billboard, so its owner can make a video or picture of it
    'ad', case when a.status in ('published', 'superseded') and a.files_purged_at is null and a.media_url is not null
               then public.ad_public_json(a) else null end,
    'payment', case when p.id is null then null else jsonb_build_object(
      'status', p.payment_status, 'provider', p.provider, 'transaction_id', p.transaction_id,
      'created_at', p.created_at, 'verified_at', p.verified_at) end
  );
end $$;

create or replace function public.get_submission_status(p_ad_id uuid, p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  a public.advertisements;
begin
  select * into a from public.advertisements
   where id = p_ad_id and submitter_token_hash = public.hash_token(p_token);
  if not found then
    raise exception 'submission not found' using errcode = 'P0002';
  end if;
  return public.ad_status_json(a);
end $$;

-- everything the signed-in account has submitted, on any device
create or replace function public.get_my_submissions() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(public.ad_status_json(m) order by m.created_at desc), '[]'::jsonb)
    from (select * from public.advertisements
           where user_id = auth.uid() and status <> 'awaiting_media'
           order by created_at desc limit 100) m;
$$;

-- Ads sent before signing in move to the account. The private token proves they
-- are the visitor's; an ad that already belongs to an account never moves.
create or replace function public.claim_submissions(p_items jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_count int; v_live boolean;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 50 then
    raise exception 'invalid list' using errcode = '22023';
  end if;
  perform 1 from public.billboard_state where id = 1 for update;
  with moved as (
    update public.advertisements a set user_id = v_uid, owner_key = 'user:' || v_uid
      from jsonb_to_recordset(p_items) as x(id uuid, token text)
     where a.id = x.id and a.user_id is null and a.submitter_token_hash = public.hash_token(x.token)
    returning a.status
  ) select count(*), coalesce(bool_or(status = 'published'), false) into v_count, v_live from moved;
  -- turns are by person, and these ads now belong to another one
  if v_live and (select billboard_mode from public.app_settings where id = 1) = 'rotation' then
    perform public.rotation_rebuild();
    update public.billboard_state set version = version + 1 where id = 1;
  end if;
  return v_count;
end $$;

-- Supabase "Before User Created" hook: sign-ups are open for Google only. The
-- email provider has to stay on for the admin's password.
create or replace function public.hook_google_signups_only(event jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case when event->'user'->'app_metadata'->>'provider' = 'google' then '{}'::jsonb
    else '{"error": {"http_code": 403, "message": "Please sign in with Google."}}'::jsonb end;
$$;

revoke execute on function public.hook_google_signups_only(jsonb) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant usage on schema public to supabase_auth_admin;
    grant execute on function public.hook_google_signups_only(jsonb) to supabase_auth_admin;
  end if;
end $$;
revoke execute on function public.ad_status_json(public.advertisements) from public, anon, authenticated;
revoke execute on function public.get_my_submissions() from public, anon;
revoke execute on function public.claim_submissions(jsonb) from public, anon;
grant execute on function public.get_my_submissions() to authenticated;
grant execute on function public.claim_submissions(jsonb) to authenticated;
grant execute on function public.get_public_settings() to anon, authenticated;
grant execute on function public.admin_update_settings(jsonb) to authenticated;
grant execute on function public.get_submission_status(uuid, text) to anon, authenticated;
