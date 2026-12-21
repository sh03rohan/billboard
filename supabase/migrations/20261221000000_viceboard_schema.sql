-- =============================================================================
-- VICEBOARD — core schema
-- Tables, constraints, indexes, Row Level Security, RPCs and storage buckets.
--
-- Security model
--   * anon / authenticated visitors can only READ the live billboard (via
--     billboard_state + get_live_billboard()) and the public settings.
--   * Submissions are created by the `submit-ad` Edge Function (service role).
--   * Submitters prove ownership of a pending submission with a random
--     submission token; only its SHA-256 hash is stored.
--   * Publication is only possible through publish_advertisement(), which is
--     executable by service_role only and called by the `admin-publish`
--     Edge Function after it has verified the caller is an admin.
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
do $$ begin
  create type public.ad_status as enum (
    'awaiting_media',   -- row created, media upload not yet finalized
    'pending_payment',  -- media uploaded, waiting for payment
    'pending_review',   -- payment submitted / verified, waiting for moderation
    'published',        -- currently live on the billboard (max one row)
    'superseded',       -- was live, replaced by a newer advertisement
    'rejected',         -- refused by a moderator
    'removed'           -- taken down by a moderator after publication
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.media_kind as enum ('image', 'video');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.payment_status as enum ('pending', 'verified', 'rejected', 'failed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.payment_provider as enum ('bkash_manual', 'bkash_api');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- admin_users
-- ---------------------------------------------------------------------------
create table if not exists public.admin_users (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null unique references auth.users (id) on delete cascade,
  role        text not null default 'moderator' check (role in ('owner', 'moderator')),
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- app_settings (single row, id = 1)
-- ---------------------------------------------------------------------------
create table if not exists public.app_settings (
  id                       smallint primary key default 1 check (id = 1),
  price_bdt                numeric(10, 2) not null default 20 check (price_bdt = 20),
  payment_mode             text not null default 'manual' check (payment_mode in ('manual', 'bkash_api')),
  bkash_number             text check (bkash_number is null or bkash_number ~ '^01[3-9][0-9]{8}$'),
  bkash_account_type       text not null default 'personal' check (bkash_account_type in ('personal', 'merchant', 'agent')),
  max_image_mb             numeric(6, 2) not null default 8  check (max_image_mb between 0.5 and 50),
  max_video_mb             numeric(6, 2) not null default 40 check (max_video_mb between 1 and 200),
  max_video_seconds        integer not null default 60 check (max_video_seconds between 3 and 300),
  min_video_seconds        integer not null default 3  check (min_video_seconds between 1 and 30),
  default_info_seconds     integer not null default 6  check (default_info_seconds between 3 and 15),
  submissions_open         boolean not null default true,
  updated_at               timestamptz not null default now()
);
insert into public.app_settings (id) values (1) on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- advertisements
-- ---------------------------------------------------------------------------
create table if not exists public.advertisements (
  id                    uuid primary key default gen_random_uuid(),
  title                 text not null check (char_length(title) between 1 and 60),
  description           text not null default '' check (char_length(description) <= 220),
  media_type            public.media_kind not null,
  -- storage path inside the private `ad-submissions` bucket
  submission_media_path text not null,
  submission_poster_path text,
  media_mime            text not null check (media_mime in ('image/jpeg', 'image/png', 'image/webp', 'video/mp4')),
  media_bytes           bigint not null check (media_bytes > 0),
  media_duration_s      numeric(8, 3) check (media_duration_s is null or media_duration_s > 0),
  media_width           integer check (media_width is null or media_width > 0),
  media_height          integer check (media_height is null or media_height > 0),
  -- public URLs, filled in at publication time (copied to the public `ad-live` bucket)
  media_url             text,
  poster_url            text,
  custom_fields         jsonb not null default '[]'::jsonb
                        check (jsonb_typeof(custom_fields) = 'array' and jsonb_array_length(custom_fields) <= 4),
  cta_text              text not null default '' check (char_length(cta_text) <= 24),
  website_url           text check (website_url is null or (website_url ~* '^https?://[^\s]+$' and char_length(website_url) <= 200)),
  contact_info          text check (contact_info is null or char_length(contact_info) <= 80),
  info_display_seconds  integer not null default 6 check (info_display_seconds between 3 and 15),
  status                public.ad_status not null default 'awaiting_media',
  reference_code        text not null unique default ('VB' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))),
  submitter_token_hash  text not null,
  submitter_ip_hash     text,
  moderation_note       text,
  moderated_by          uuid references auth.users (id) on delete set null,
  moderated_at          timestamptz,
  published_at          timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint video_needs_duration check (media_type = 'image' or media_duration_s is not null),
  constraint published_has_url check (status not in ('published', 'superseded') or media_url is not null)
);

-- at most one advertisement can be live at any time
create unique index if not exists advertisements_one_published
  on public.advertisements ((true)) where status = 'published';
create index if not exists advertisements_status_created_idx
  on public.advertisements (status, created_at desc);
create index if not exists advertisements_ip_created_idx
  on public.advertisements (submitter_ip_hash, created_at desc);

-- ---------------------------------------------------------------------------
-- payments
-- ---------------------------------------------------------------------------
create table if not exists public.payments (
  id                 uuid primary key default gen_random_uuid(),
  advertisement_id   uuid not null references public.advertisements (id) on delete cascade,
  amount             numeric(10, 2) not null check (amount = 20),
  currency           text not null default 'BDT' check (currency = 'BDT'),
  provider           public.payment_provider not null,
  transaction_id     text check (transaction_id is null or transaction_id ~ '^[A-Z0-9]{8,12}$'),
  provider_payment_id text,              -- bKash paymentID (API mode)
  sender_number      text check (sender_number is null or sender_number ~ '^01[3-9][0-9]{8}$'),
  payment_status     public.payment_status not null default 'pending',
  verification_data  jsonb not null default '{}'::jsonb,
  reviewed_by        uuid references auth.users (id) on delete set null,
  created_at         timestamptz not null default now(),
  verified_at        timestamptz,
  constraint verified_has_trx check (payment_status <> 'verified' or transaction_id is not null)
);

-- A transaction ID can never be used twice (replay / duplicate protection),
-- except for rows that were explicitly rejected or failed.
create unique index if not exists payments_unique_trx
  on public.payments (transaction_id)
  where transaction_id is not null and payment_status in ('pending', 'verified');
create unique index if not exists payments_unique_provider_payment
  on public.payments (provider_payment_id) where provider_payment_id is not null;
-- An advertisement can only have one open/verified payment at a time.
create unique index if not exists payments_one_active_per_ad
  on public.payments (advertisement_id) where payment_status in ('pending', 'verified');
create index if not exists payments_status_idx on public.payments (payment_status, created_at desc);

-- ---------------------------------------------------------------------------
-- billboard_state (single row, id = 1)
-- ---------------------------------------------------------------------------
create table if not exists public.billboard_state (
  id                       smallint primary key default 1 check (id = 1),
  active_advertisement_id  uuid references public.advertisements (id) on delete set null,
  updated_at               timestamptz not null default now(),
  version                  bigint not null default 1
);
insert into public.billboard_state (id) values (1) on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- audit_log
-- ---------------------------------------------------------------------------
create table if not exists public.audit_log (
  id          bigint generated always as identity primary key,
  actor       uuid references auth.users (id) on delete set null,
  action      text not null,
  target_id   uuid,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists audit_log_created_idx on public.audit_log (created_at desc);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists advertisements_touch on public.advertisements;
create trigger advertisements_touch before update on public.advertisements
  for each row execute function public.touch_updated_at();

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admin_users where user_id = auth.uid());
$$;

create or replace function public.hash_token(p_token text) returns text
language sql immutable set search_path = public, extensions as $$
  select encode(extensions.digest(convert_to(p_token, 'UTF8'), 'sha256'), 'hex');
$$;

-- Public, display-safe projection of an advertisement.
create or replace function public.ad_public_json(a public.advertisements) returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'id', a.id,
    'title', a.title,
    'description', a.description,
    'media_type', a.media_type,
    'media_url', a.media_url,
    'poster_url', a.poster_url,
    'custom_fields', a.custom_fields,
    'cta_text', a.cta_text,
    'website_url', a.website_url,
    'contact_info', a.contact_info,
    'info_display_seconds', a.info_display_seconds,
    'published_at', a.published_at
  );
$$;

-- ---------------------------------------------------------------------------
-- Public RPCs
-- ---------------------------------------------------------------------------

-- Live billboard snapshot. `server_now` lets clients compute their clock
-- offset so the Last Updated timer is identical for every visitor.
create or replace function public.get_live_billboard() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'updated_at', s.updated_at,
    'version', s.version,
    'server_now', now(),
    'advertisement', case when a.id is not null and a.status = 'published' then public.ad_public_json(a) else null end
  )
  from public.billboard_state s
  left join public.advertisements a on a.id = s.active_advertisement_id
  where s.id = 1;
$$;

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
    'submissions_open', submissions_open
  ) from public.app_settings where id = 1;
$$;

-- Status lookup for a submitter holding the submission token.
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
    'moderation_note', case when a.status in ('rejected', 'removed') then a.moderation_note else null end,
    'created_at', a.created_at,
    'published_at', a.published_at,
    'payment', case when p.id is null then null else jsonb_build_object(
      'status', p.payment_status, 'provider', p.provider, 'transaction_id', p.transaction_id,
      'created_at', p.created_at, 'verified_at', p.verified_at) end
  );
end $$;

-- Manual bKash workflow: the submitter reports the TrxID of the payment they
-- made. It is stored as PENDING; nothing is published until an administrator
-- has checked the transaction in the bKash account and approved it.
create or replace function public.submit_manual_payment(
  p_ad_id uuid, p_token text, p_transaction_id text, p_sender_number text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  a public.advertisements;
  s public.app_settings;
  v_trx text := upper(regexp_replace(coalesce(p_transaction_id, ''), '\s', '', 'g'));
  v_sender text := regexp_replace(coalesce(p_sender_number, ''), '[^0-9]', '', 'g');
  v_payment_id uuid;
begin
  select * into s from public.app_settings where id = 1;
  if s.payment_mode <> 'manual' then
    raise exception 'manual payments are disabled' using errcode = 'P0001';
  end if;
  if s.bkash_number is null then
    raise exception 'payments are not configured yet' using errcode = 'P0001';
  end if;
  if v_trx !~ '^[A-Z0-9]{8,12}$' then
    raise exception 'invalid transaction id' using errcode = '22023';
  end if;
  if v_sender like '880%' then v_sender := substr(v_sender, 3); end if;
  if v_sender !~ '^01[3-9][0-9]{8}$' then
    raise exception 'invalid sender number' using errcode = '22023';
  end if;

  select * into a from public.advertisements
   where id = p_ad_id and submitter_token_hash = public.hash_token(p_token)
   for update;
  if not found then
    raise exception 'submission not found' using errcode = 'P0002';
  end if;
  if a.status <> 'pending_payment' then
    raise exception 'submission is not awaiting payment (status: %)', a.status using errcode = 'P0001';
  end if;

  begin
    insert into public.payments (advertisement_id, amount, currency, provider, transaction_id, sender_number, payment_status)
    values (a.id, 20, 'BDT', 'bkash_manual', v_trx, v_sender, 'pending')
    returning id into v_payment_id;
  exception when unique_violation then
    raise exception 'this transaction id has already been submitted' using errcode = '23505';
  end;

  update public.advertisements set status = 'pending_review' where id = a.id;
  insert into public.audit_log (action, target_id, details)
  values ('payment.submitted', a.id, jsonb_build_object('payment_id', v_payment_id, 'provider', 'bkash_manual'));

  return jsonb_build_object('payment_id', v_payment_id, 'status', 'pending');
end $$;

-- ---------------------------------------------------------------------------
-- Admin RPCs (caller must be listed in admin_users)
-- ---------------------------------------------------------------------------
create or replace function public.assert_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'admin privileges required' using errcode = '42501';
  end if;
end $$;

create or replace function public.admin_review_payment(p_payment_id uuid, p_approve boolean, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.payments;
begin
  perform public.assert_admin();
  select * into p from public.payments where id = p_payment_id for update;
  if not found then raise exception 'payment not found' using errcode = 'P0002'; end if;
  if p.payment_status <> 'pending' then
    raise exception 'payment already %', p.payment_status using errcode = 'P0001';
  end if;
  update public.payments
     set payment_status = case when p_approve then 'verified'::public.payment_status else 'rejected'::public.payment_status end,
         verified_at = case when p_approve then now() else null end,
         reviewed_by = auth.uid(),
         verification_data = verification_data || jsonb_build_object(
           'manual_review', jsonb_build_object('approved', p_approve, 'note', p_note, 'at', now(), 'by', auth.uid()))
   where id = p.id;
  if not p_approve then
    -- the submitter may submit a corrected transaction id
    update public.advertisements set status = 'pending_payment'
     where id = p.advertisement_id and status = 'pending_review';
  end if;
  insert into public.audit_log (actor, action, target_id, details)
  values (auth.uid(), case when p_approve then 'payment.verified' else 'payment.rejected' end, p.advertisement_id,
          jsonb_build_object('payment_id', p.id, 'note', p_note));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_reject_advertisement(p_ad_id uuid, p_reason text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.advertisements;
begin
  perform public.assert_admin();
  select * into a from public.advertisements where id = p_ad_id for update;
  if not found then raise exception 'advertisement not found' using errcode = 'P0002'; end if;
  if a.status not in ('awaiting_media', 'pending_payment', 'pending_review') then
    raise exception 'cannot reject an advertisement with status %', a.status using errcode = 'P0001';
  end if;
  update public.advertisements
     set status = 'rejected', moderation_note = left(coalesce(p_reason, ''), 500),
         moderated_by = auth.uid(), moderated_at = now()
   where id = a.id;
  insert into public.audit_log (actor, action, target_id, details)
  values (auth.uid(), 'ad.rejected', a.id, jsonb_build_object('reason', p_reason));
  return jsonb_build_object('ok', true);
end $$;

-- Takes an advertisement down. If it is currently live, the billboard is
-- cleared (atomically) and the Last Updated timer restarts.
create or replace function public.admin_remove_advertisement(p_ad_id uuid, p_reason text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.advertisements; s public.billboard_state;
begin
  perform public.assert_admin();
  select * into s from public.billboard_state where id = 1 for update;
  select * into a from public.advertisements where id = p_ad_id for update;
  if not found then raise exception 'advertisement not found' using errcode = 'P0002'; end if;
  if a.status not in ('published', 'superseded') then
    raise exception 'only published or superseded advertisements can be removed' using errcode = 'P0001';
  end if;
  update public.advertisements
     set status = 'removed', moderation_note = left(coalesce(p_reason, ''), 500),
         moderated_by = auth.uid(), moderated_at = now()
   where id = a.id;
  if s.active_advertisement_id = a.id then
    update public.billboard_state
       set active_advertisement_id = null, updated_at = now(), version = version + 1
     where id = 1;
  end if;
  insert into public.audit_log (actor, action, target_id, details)
  values (auth.uid(), 'ad.removed', a.id, jsonb_build_object('reason', p_reason, 'was_live', s.active_advertisement_id = a.id));
  return jsonb_build_object('ok', true, 'was_live', s.active_advertisement_id = a.id);
end $$;

create or replace function public.admin_emergency_reset(p_reason text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.billboard_state;
begin
  perform public.assert_admin();
  select * into s from public.billboard_state where id = 1 for update;
  update public.advertisements
     set status = 'removed', moderation_note = left('Emergency reset: ' || coalesce(p_reason, ''), 500),
         moderated_by = auth.uid(), moderated_at = now()
   where status = 'published';
  update public.billboard_state
     set active_advertisement_id = null, updated_at = now(), version = version + 1
   where id = 1;
  insert into public.audit_log (actor, action, target_id, details)
  values (auth.uid(), 'billboard.emergency_reset', s.active_advertisement_id, jsonb_build_object('reason', p_reason));
  return jsonb_build_object('ok', true);
end $$;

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
    updated_at           = now()
  where id = 1;
  insert into public.audit_log (actor, action, details) values (auth.uid(), 'settings.updated', p);
  return public.get_public_settings();
end $$;

-- ---------------------------------------------------------------------------
-- Service-role only: atomic publication
-- ---------------------------------------------------------------------------
-- Called by the `admin-publish` Edge Function after it has (1) verified the
-- caller is an admin and (2) copied the media into the public bucket.
create or replace function public.publish_advertisement(
  p_ad_id uuid, p_media_url text, p_poster_url text, p_admin uuid
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  a public.advertisements;
  s public.billboard_state;
begin
  if not exists (select 1 from public.admin_users where user_id = p_admin) then
    raise exception 'admin privileges required' using errcode = '42501';
  end if;

  -- Serialize all publications on the single billboard row.
  select * into s from public.billboard_state where id = 1 for update;
  select * into a from public.advertisements where id = p_ad_id for update;
  if not found then raise exception 'advertisement not found' using errcode = 'P0002'; end if;
  if a.status <> 'pending_review' then
    raise exception 'advertisement is not awaiting review (status: %)', a.status using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.payments
                  where advertisement_id = a.id and payment_status = 'verified') then
    raise exception 'advertisement has no verified payment' using errcode = 'P0001';
  end if;
  if coalesce(p_media_url, '') !~ '^https?://' then
    raise exception 'invalid media url' using errcode = '22023';
  end if;

  update public.advertisements set status = 'superseded'
   where status = 'published' and id <> a.id;

  update public.advertisements
     set status = 'published', media_url = p_media_url, poster_url = p_poster_url,
         published_at = now(), moderated_by = p_admin, moderated_at = now()
   where id = a.id;

  update public.billboard_state
     set active_advertisement_id = a.id, updated_at = now(), version = version + 1
   where id = 1
  returning * into s;

  insert into public.audit_log (actor, action, target_id, details)
  values (p_admin, 'ad.published', a.id, jsonb_build_object('previous', s.active_advertisement_id));

  return jsonb_build_object('ok', true, 'updated_at', s.updated_at, 'version', s.version);
end $$;

-- ---------------------------------------------------------------------------
-- Service-role only: bKash API payment bookkeeping (used by Edge Functions)
-- ---------------------------------------------------------------------------
create or replace function public.record_bkash_api_payment(
  p_ad_id uuid, p_payment_id text, p_trx_id text, p_amount numeric, p_raw jsonb
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.advertisements; v_id uuid;
begin
  select * into a from public.advertisements where id = p_ad_id for update;
  if not found then raise exception 'advertisement not found' using errcode = 'P0002'; end if;
  if p_amount <> 20 then raise exception 'amount mismatch' using errcode = 'P0001'; end if;

  update public.payments
     set transaction_id = p_trx_id, payment_status = 'verified', verified_at = now(),
         verification_data = verification_data || jsonb_build_object('execute', p_raw)
   where provider_payment_id = p_payment_id and advertisement_id = a.id and payment_status = 'pending'
  returning id into v_id;
  if v_id is null then
    raise exception 'no pending payment for this bKash paymentID' using errcode = 'P0001';
  end if;

  if a.status = 'pending_payment' then
    update public.advertisements set status = 'pending_review' where id = a.id;
  end if;
  insert into public.audit_log (action, target_id, details)
  values ('payment.verified', a.id, jsonb_build_object('payment_id', v_id, 'provider', 'bkash_api', 'trx', p_trx_id));
  return jsonb_build_object('ok', true, 'payment_id', v_id);
end $$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.admin_users     enable row level security;
alter table public.app_settings    enable row level security;
alter table public.advertisements  enable row level security;
alter table public.payments        enable row level security;
alter table public.billboard_state enable row level security;
alter table public.audit_log       enable row level security;

-- Visitors may read the billboard pointer (needed for Realtime change events).
drop policy if exists billboard_state_public_read on public.billboard_state;
create policy billboard_state_public_read on public.billboard_state
  for select to anon, authenticated using (true);

-- Published advertisement rows are public; everything else is admin-only.
drop policy if exists advertisements_public_read on public.advertisements;
create policy advertisements_public_read on public.advertisements
  for select to anon, authenticated using (status = 'published');
drop policy if exists advertisements_admin_read on public.advertisements;
create policy advertisements_admin_read on public.advertisements
  for select to authenticated using (public.is_admin());

drop policy if exists payments_admin_read on public.payments;
create policy payments_admin_read on public.payments
  for select to authenticated using (public.is_admin());

drop policy if exists admin_users_self_read on public.admin_users;
create policy admin_users_self_read on public.admin_users
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

drop policy if exists app_settings_admin_read on public.app_settings;
create policy app_settings_admin_read on public.app_settings
  for select to authenticated using (public.is_admin());

drop policy if exists audit_log_admin_read on public.audit_log;
create policy audit_log_admin_read on public.audit_log
  for select to authenticated using (public.is_admin());

-- No INSERT/UPDATE/DELETE policies exist: all writes go through the
-- SECURITY DEFINER functions above or the service role.

-- Column privileges: never expose token / ip hashes through the REST API.
revoke all on public.advertisements from anon, authenticated;
grant select (id, title, description, media_type, media_url, poster_url, custom_fields, cta_text,
              website_url, contact_info, info_display_seconds, status, reference_code, published_at,
              created_at, updated_at, submission_media_path, submission_poster_path, media_mime,
              media_bytes, media_duration_s, media_width, media_height, moderation_note,
              moderated_by, moderated_at)
  on public.advertisements to authenticated;
grant select (id, title, description, media_type, media_url, poster_url, custom_fields, cta_text,
              website_url, contact_info, info_display_seconds, status, published_at)
  on public.advertisements to anon;
revoke all on public.payments, public.admin_users, public.app_settings, public.audit_log from anon;
revoke insert, update, delete on public.payments, public.admin_users, public.app_settings,
  public.audit_log, public.billboard_state from authenticated;
revoke insert, update, delete on public.billboard_state from anon;
grant select on public.billboard_state to anon, authenticated;
grant select on public.payments, public.admin_users, public.app_settings, public.audit_log to authenticated;

-- Function privileges
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.get_live_billboard()                         to anon, authenticated;
grant execute on function public.get_public_settings()                        to anon, authenticated;
grant execute on function public.get_submission_status(uuid, text)            to anon, authenticated;
grant execute on function public.submit_manual_payment(uuid, text, text, text) to anon, authenticated;
grant execute on function public.is_admin()                                    to authenticated;
grant execute on function public.admin_review_payment(uuid, boolean, text)     to authenticated;
grant execute on function public.admin_reject_advertisement(uuid, text)        to authenticated;
grant execute on function public.admin_remove_advertisement(uuid, text)        to authenticated;
grant execute on function public.admin_emergency_reset(text)                   to authenticated;
grant execute on function public.admin_update_settings(jsonb)                  to authenticated;
-- internal helpers used inside SECURITY DEFINER bodies / RLS policies
grant execute on function public.assert_admin()                                to authenticated;
grant execute on function public.touch_updated_at()                            to authenticated, service_role;
grant execute on function public.hash_token(text)                              to service_role;
grant execute on function public.ad_public_json(public.advertisements)         to service_role;
grant execute on function public.publish_advertisement(uuid, text, text, uuid) to service_role;
grant execute on function public.record_bkash_api_payment(uuid, text, text, numeric, jsonb) to service_role;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: broadcast billboard_state changes to every connected visitor.
-- ---------------------------------------------------------------------------
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.billboard_state;
    exception when duplicate_object then null; end;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Storage buckets
--   ad-submissions : private. Written only through signed upload URLs issued
--                    by the submit-ad Edge Function; admins can read (signed
--                    URLs) to moderate.
--   ad-live        : public read. Written only by the admin-publish function.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('ad-submissions', 'ad-submissions', false, 209715200,
   array['image/jpeg', 'image/png', 'image/webp', 'video/mp4']),
  ('ad-live', 'ad-live', true, 209715200,
   array['image/jpeg', 'image/png', 'image/webp', 'video/mp4'])
on conflict (id) do update set public = excluded.public,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "admins read submissions" on storage.objects;
create policy "admins read submissions" on storage.objects
  for select to authenticated using (bucket_id = 'ad-submissions' and public.is_admin());
