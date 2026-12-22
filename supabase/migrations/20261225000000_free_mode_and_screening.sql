-- =============================================================================
-- Free mode + text screening
--
-- * app_settings.payments_enabled: when off, new submissions are free
-- * app_settings.review_all_free : when on, every free ad waits for an admin
-- * advertisements.free_submission: the ad was submitted while payments were off
--   (stays free even if payments are switched on later)
-- * advertisements.review_reasons: what the word-list screening found
--   ([{category, field, term}]); a non-empty list means an admin must approve
--
-- A free ad whose text is clean (and review_all_free is off) is published by
-- the submit-ad function right after its upload is verified, through
-- publish_free_advertisement() (service_role only). Paid ads keep the manual
-- flow: payment verified by an admin, then published by an admin.
-- =============================================================================

alter table public.app_settings
  add column if not exists payments_enabled boolean not null default true,
  add column if not exists review_all_free boolean not null default false;

alter table public.advertisements
  add column if not exists free_submission boolean not null default false,
  add column if not exists review_reasons jsonb not null default '[]'::jsonb
    check (jsonb_typeof(review_reasons) = 'array');

grant select (free_submission, review_reasons) on public.advertisements to authenticated;

-- settings ----------------------------------------------------------------------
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
  ) from public.app_settings where id = 1;
$$;

create or replace function public.admin_update_settings(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_admin();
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
    updated_at           = now()
  where id = 1;
  insert into public.audit_log (actor, action, details) values (auth.uid(), 'settings.updated', p);
  return public.get_public_settings();
end $$;

-- publishing ------------------------------------------------------------------------
-- Shared by the admin path and the automatic free path. Not callable directly.
create or replace function public.publish_ad_internal(
  p_ad_id uuid, p_media_url text, p_poster_url text, p_actor uuid, p_action text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  a public.advertisements;
  s public.billboard_state;
begin
  -- Serialize all publications on the single billboard row.
  select * into s from public.billboard_state where id = 1 for update;
  select * into a from public.advertisements where id = p_ad_id for update;
  if not found then raise exception 'advertisement not found' using errcode = 'P0002'; end if;
  if a.status <> 'pending_review' then
    raise exception 'advertisement is not awaiting review (status: %)', a.status using errcode = 'P0001';
  end if;
  if coalesce(p_media_url, '') !~ '^https?://' then
    raise exception 'invalid media url' using errcode = '22023';
  end if;

  update public.advertisements set status = 'superseded'
   where status = 'published' and id <> a.id;

  update public.advertisements
     set status = 'published', media_url = p_media_url, poster_url = p_poster_url,
         published_at = now(), moderated_by = p_actor, moderated_at = now()
   where id = a.id;

  update public.billboard_state
     set active_advertisement_id = a.id, updated_at = now(), version = version + 1
   where id = 1
  returning * into s;

  insert into public.audit_log (actor, action, target_id, details)
  values (p_actor, p_action, a.id, jsonb_build_object('previous', s.active_advertisement_id));

  return jsonb_build_object('ok', true, 'updated_at', s.updated_at, 'version', s.version);
end $$;

-- admin path (service role, on behalf of a verified admin): paid ads need a
-- verified payment; free ads don't
create or replace function public.publish_advertisement(
  p_ad_id uuid, p_media_url text, p_poster_url text, p_admin uuid
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.advertisements;
begin
  if not exists (select 1 from public.admin_users where user_id = p_admin) then
    raise exception 'admin privileges required' using errcode = '42501';
  end if;
  select * into a from public.advertisements where id = p_ad_id;
  if not found then raise exception 'advertisement not found' using errcode = 'P0002'; end if;
  if not a.free_submission and not exists (select 1 from public.payments
                  where advertisement_id = a.id and payment_status = 'verified') then
    raise exception 'advertisement has no verified payment' using errcode = 'P0001';
  end if;
  return public.publish_ad_internal(p_ad_id, p_media_url, p_poster_url, p_admin, 'ad.published');
end $$;

-- automatic path (service role, from submit-ad): only a free ad whose text
-- passed screening, and only while the settings allow automatic publication
create or replace function public.publish_free_advertisement(
  p_ad_id uuid, p_media_url text, p_poster_url text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.advertisements; s public.app_settings;
begin
  select * into s from public.app_settings where id = 1;
  select * into a from public.advertisements where id = p_ad_id;
  if not found then raise exception 'advertisement not found' using errcode = 'P0002'; end if;
  if not a.free_submission then
    raise exception 'not a free submission' using errcode = 'P0001';
  end if;
  if jsonb_array_length(a.review_reasons) > 0 then
    raise exception 'flagged by screening: needs an administrator' using errcode = 'P0001';
  end if;
  if s.review_all_free then
    raise exception 'free ads are reviewed manually right now' using errcode = 'P0001';
  end if;
  return public.publish_ad_internal(p_ad_id, p_media_url, p_poster_url, null, 'ad.published_auto');
end $$;

-- submitter status page: say why an ad is waiting -------------------------------------
create or replace function public.get_submission_status(p_ad_id uuid, p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  a public.advertisements;
  p public.payments;
begin
  select * into a from public.advertisements
   where id = p_ad_id and submitter_token_hash = public.hash_token(p_token);
  if not found then
    raise exception 'submission not found' using errcode = 'P0002';
  end if;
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
    'payment', case when p.id is null then null else jsonb_build_object(
      'status', p.payment_status, 'provider', p.provider, 'transaction_id', p.transaction_id,
      'created_at', p.created_at, 'verified_at', p.verified_at) end
  );
end $$;

-- the "received" email is due once the upload is finished, whatever comes next
-- (free ads skip pending_payment and go straight to review or live)
create or replace function public.ad_status_emails() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is not distinct from old.status then
    return null;
  end if;
  if old.status = 'awaiting_media' then
    update public.email_outbox set status = 'pending', next_attempt_at = now()
     where advertisement_id = new.id and kind = 'received' and status = 'waiting';
  end if;
  if new.status in ('published', 'rejected', 'removed', 'superseded') then
    perform public.enqueue_email(new.id, new.status::text, new.status::text,
                                 jsonb_build_object('note', nullif(new.moderation_note, '')));
  end if;
  return null;
end $$;

revoke execute on function public.publish_ad_internal(uuid, text, text, uuid, text) from public, anon, authenticated;
revoke execute on function public.publish_advertisement(uuid, text, text, uuid) from public, anon, authenticated;
revoke execute on function public.publish_free_advertisement(uuid, text, text) from public, anon, authenticated;
grant execute on function public.publish_advertisement(uuid, text, text, uuid) to service_role;
grant execute on function public.publish_free_advertisement(uuid, text, text) to service_role;
grant execute on function public.get_public_settings() to anon, authenticated;
grant execute on function public.admin_update_settings(jsonb) to authenticated;
grant execute on function public.get_submission_status(uuid, text) to anon, authenticated;
revoke execute on function public.ad_status_emails() from public, anon, authenticated;
