-- =============================================================================
-- Phase 5d: optional email notifications for advertisers
--
-- * ad_contacts   : the address a submitter chose to give (optional, one per ad)
-- * email_outbox  : one row per email to send; status changes enqueue rows via
--                   triggers, so every path (Edge Functions, admin RPCs, bKash
--                   callback) is covered without changing it
-- * the `notify` Edge Function claims pending rows, sends them through Resend
--   and records the result; it is woken right after a row is queued (pg_net)
--   and every 10 minutes by pg_cron for retries
--
-- Everything here is service_role only, except two admin RPCs (masked address
-- + delivery status, and "send failed emails again").
-- =============================================================================

create table if not exists public.ad_contacts (
  advertisement_id uuid primary key references public.advertisements (id) on delete cascade,
  email            text not null check (char_length(email) between 6 and 254
                                        and email ~* '^[^@\s]+@[a-z0-9.-]+\.[a-z]{2,63}$'),
  created_at       timestamptz not null default now()
);
alter table public.ad_contacts enable row level security;
revoke all on public.ad_contacts from anon, authenticated;

create table if not exists public.email_outbox (
  id               bigint generated always as identity primary key,
  advertisement_id uuid not null references public.advertisements (id) on delete cascade,
  kind             text not null check (kind in ('received', 'payment_verified', 'payment_rejected',
                                                 'published', 'rejected', 'removed', 'superseded')),
  -- one email per (ad, dedupe); payment rejections dedupe per payment
  dedupe           text not null,
  -- waiting: queued but not yet due (the "received" email waits for the upload)
  status           text not null default 'pending'
                   check (status in ('waiting', 'pending', 'sending', 'sent', 'failed')),
  -- data only known when the email was queued (tracking link, moderator note);
  -- cleared once the email has been sent
  payload          jsonb not null default '{}'::jsonb,
  attempts         integer not null default 0,
  next_attempt_at  timestamptz not null default now(),
  last_error       text,
  provider_id      text,
  created_at       timestamptz not null default now(),
  sent_at          timestamptz,
  unique (advertisement_id, dedupe)
);
create index if not exists email_outbox_due_idx on public.email_outbox (status, next_attempt_at);
create index if not exists email_outbox_sent_idx on public.email_outbox (sent_at) where status = 'sent';
alter table public.email_outbox enable row level security;
revoke all on public.email_outbox from anon, authenticated;

-- -----------------------------------------------------------------------------
-- queueing
-- -----------------------------------------------------------------------------
create or replace function public.enqueue_email(p_ad uuid, p_kind text, p_dedupe text, p_payload jsonb default '{}'::jsonb)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.ad_contacts where advertisement_id = p_ad) then
    return; -- the submitter did not ask for emails
  end if;
  insert into public.email_outbox (advertisement_id, kind, dedupe, payload)
  values (p_ad, p_kind, p_dedupe, coalesce(p_payload, '{}'::jsonb))
  on conflict (advertisement_id, dedupe) do nothing;
end $$;

create or replace function public.ad_status_emails() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is not distinct from old.status then
    return null;
  end if;
  if new.status = 'pending_payment' and old.status = 'awaiting_media' then
    -- upload finished: the "received" email (queued at create time) is now due
    update public.email_outbox set status = 'pending', next_attempt_at = now()
     where advertisement_id = new.id and kind = 'received' and status = 'waiting';
  elsif new.status in ('published', 'rejected', 'removed', 'superseded') then
    perform public.enqueue_email(new.id, new.status::text, new.status::text,
                                 jsonb_build_object('note', nullif(new.moderation_note, '')));
  end if;
  return null;
end $$;
drop trigger if exists advertisements_status_emails on public.advertisements;
create trigger advertisements_status_emails after update of status on public.advertisements
  for each row execute function public.ad_status_emails();

create or replace function public.payment_status_emails() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.payment_status is not distinct from old.payment_status then
    return null;
  end if;
  if new.payment_status = 'verified' then
    perform public.enqueue_email(new.advertisement_id, 'payment_verified', 'payment_verified', '{}'::jsonb);
  elsif new.payment_status = 'rejected' then
    perform public.enqueue_email(new.advertisement_id, 'payment_rejected', 'payment_rejected:' || new.id::text,
      jsonb_build_object('note', nullif(new.verification_data #>> '{manual_review,note}', ''),
                         'transaction_id', new.transaction_id));
  end if;
  return null;
end $$;
drop trigger if exists payments_status_emails on public.payments;
create trigger payments_status_emails after insert or update of payment_status on public.payments
  for each row execute function public.payment_status_emails();

-- Wake the `notify` function right after something became due. pg_net queues
-- the request inside this transaction, so a rolled-back change sends nothing.
-- Silently does nothing where pg_net / Vault are not available (tests).
create or replace function public.kick_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_url text; v_secret text;
begin
  if not exists (select 1 from public.email_outbox where status = 'pending' and next_attempt_at <= now()) then
    return null;
  end if;
  if to_regproc('net.http_post') is null or to_regclass('vault.decrypted_secrets') is null then
    return null;
  end if;
  execute $q$select (select decrypted_secret from vault.decrypted_secrets where name = 'project_url'),
                    (select decrypted_secret from vault.decrypted_secrets where name = 'cleanup_secret')$q$
     into v_url, v_secret;
  if v_url is null or v_secret is null then
    return null;
  end if;
  execute $q$select net.http_post(url := $1, headers := $2, body := '{}'::jsonb, timeout_milliseconds := 30000)$q$
    using v_url || '/functions/v1/notify',
          jsonb_build_object('Content-Type', 'application/json', 'x-cleanup-secret', v_secret);
  return null;
exception when others then
  -- never let a notification problem block a payment or a moderation action
  raise warning 'kick_notify: %', sqlerrm;
  return null;
end $$;
drop trigger if exists email_outbox_kick on public.email_outbox;
create trigger email_outbox_kick after insert or update of status on public.email_outbox
  for each statement execute function public.kick_notify();

-- -----------------------------------------------------------------------------
-- sending (service_role, used by the `notify` Edge Function)
-- -----------------------------------------------------------------------------
-- Leases up to p_limit due emails (pending, or "sending" whose lease ran out).
create or replace function public.claim_emails(p_limit integer)
returns table (id bigint, advertisement_id uuid, kind text, email text, payload jsonb, attempts integer,
               reference_code text, title text, ad_status public.ad_status)
language sql security definer set search_path = public as $$
  with due as (
    select o.id from public.email_outbox o
     where o.status in ('pending', 'sending') and o.next_attempt_at <= now()
     order by o.id
     limit greatest(0, least(p_limit, 50))
     for update skip locked
  ), claimed as (
    update public.email_outbox o
       set status = 'sending', attempts = o.attempts + 1, next_attempt_at = now() + interval '5 minutes'
      from due where o.id = due.id
    returning o.*
  )
  select c.id, c.advertisement_id, c.kind, k.email, c.payload, c.attempts, a.reference_code, a.title, a.status
    from claimed c
    join public.ad_contacts k on k.advertisement_id = c.advertisement_id
    join public.advertisements a on a.id = c.advertisement_id
   order by c.id;
$$;

-- p_outcome: 'sent' | 'retry' (temporary problem) | 'failed' (permanent) | 'defer' (quota; not an attempt)
create or replace function public.complete_email(p_id bigint, p_outcome text, p_error text default null,
                                                 p_provider_id text default null, p_retry_at timestamptz default null)
returns void
language plpgsql security definer set search_path = public as $$
declare o public.email_outbox;
begin
  select * into o from public.email_outbox where id = p_id for update;
  if not found then return; end if;
  if p_outcome = 'sent' then
    update public.email_outbox
       set status = 'sent', sent_at = now(), provider_id = p_provider_id, last_error = null, payload = '{}'::jsonb
     where id = p_id;
  elsif p_outcome = 'defer' then
    update public.email_outbox
       set status = 'pending', attempts = greatest(0, attempts - 1), last_error = left(p_error, 500),
           next_attempt_at = coalesce(p_retry_at, now() + interval '1 hour')
     where id = p_id;
  elsif p_outcome = 'retry' and o.attempts < 6 then
    update public.email_outbox
       set status = 'pending', last_error = left(p_error, 500),
           next_attempt_at = now() + make_interval(mins => 5 * o.attempts * o.attempts)
     where id = p_id;
  else
    update public.email_outbox set status = 'failed', last_error = left(coalesce(p_error, 'failed'), 500) where id = p_id;
  end if;
end $$;

create or replace function public.emails_sent_since(p_since timestamptz) returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.email_outbox where status = 'sent' and sent_at >= p_since;
$$;

-- Erase addresses (and any undelivered payload) once an ad's history has
-- passed the retention period. Live and in-progress ads keep theirs, so the
-- "your ad was replaced / removed" emails can still be sent.
create or replace function public.erase_stale_contacts() returns integer
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  with stale as (
    select a.id from public.advertisements a, public.app_settings s
     where s.id = 1
       and a.status in ('rejected', 'superseded', 'removed')
       and coalesce(a.superseded_at, a.moderated_at, a.updated_at) < now() - make_interval(days => s.file_retention_days)
  ), gone as (
    delete from public.ad_contacts c using stale where c.advertisement_id = stale.id returning c.advertisement_id
  )
  select count(*) into v from gone;
  update public.email_outbox o set payload = '{}'::jsonb,
         status = case when o.status in ('waiting', 'pending', 'sending') then 'failed' else o.status end,
         last_error = case when o.status in ('waiting', 'pending', 'sending') then 'address erased (retention)' else o.last_error end
   where not exists (select 1 from public.ad_contacts c where c.advertisement_id = o.advertisement_id)
     and (o.payload <> '{}'::jsonb or o.status in ('waiting', 'pending', 'sending'));
  return v;
end $$;

-- -----------------------------------------------------------------------------
-- admin
-- -----------------------------------------------------------------------------
create or replace function public.mask_email(p text) returns text
language sql immutable as $$
  select case when p is null then null
              else left(split_part(p, '@', 1), 1) || '***@' || split_part(p, '@', 2) end
$$;

create or replace function public.admin_email_status(p_ad_ids uuid[])
returns table (advertisement_id uuid, email_masked text, kind text, status text, attempts integer,
               last_error text, sent_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_admin();
  return query
    select k.advertisement_id, public.mask_email(k.email), o.kind, o.status, o.attempts, o.last_error, o.sent_at, o.created_at
      from public.ad_contacts k
      left join public.email_outbox o on o.advertisement_id = k.advertisement_id
     where k.advertisement_id = any(p_ad_ids)
     order by k.advertisement_id, o.id;
end $$;

create or replace function public.admin_retry_emails(p_ad_id uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  perform public.assert_admin();
  update public.email_outbox set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null
   where advertisement_id = p_ad_id and status = 'failed'
     and exists (select 1 from public.ad_contacts c where c.advertisement_id = p_ad_id);
  get diagnostics v = row_count;
  insert into public.audit_log (actor, action, target_id, details)
  values (auth.uid(), 'email.retry', p_ad_id, jsonb_build_object('emails', v));
  return v;
end $$;

-- -----------------------------------------------------------------------------
-- privileges
-- -----------------------------------------------------------------------------
revoke execute on function public.enqueue_email(uuid, text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.ad_status_emails() from public, anon, authenticated;
revoke execute on function public.payment_status_emails() from public, anon, authenticated;
revoke execute on function public.kick_notify() from public, anon, authenticated;
revoke execute on function public.claim_emails(integer) from public, anon, authenticated;
revoke execute on function public.complete_email(bigint, text, text, text, timestamptz) from public, anon, authenticated;
revoke execute on function public.emails_sent_since(timestamptz) from public, anon, authenticated;
revoke execute on function public.erase_stale_contacts() from public, anon, authenticated;
revoke execute on function public.admin_email_status(uuid[]) from public, anon;
revoke execute on function public.admin_retry_emails(uuid) from public, anon;
grant execute on function public.claim_emails(integer) to service_role;
grant execute on function public.complete_email(bigint, text, text, text, timestamptz) to service_role;
grant execute on function public.emails_sent_since(timestamptz) to service_role;
grant execute on function public.erase_stale_contacts() to service_role;
grant execute on function public.enqueue_email(uuid, text, text, jsonb) to service_role;
grant execute on function public.admin_email_status(uuid[]) to authenticated;
grant execute on function public.admin_retry_emails(uuid) to authenticated;
grant all on public.ad_contacts, public.email_outbox to service_role;

-- -----------------------------------------------------------------------------
-- schedule: retry sweep every 10 minutes, address erasure hourly
-- (same Vault secrets as the cleanup job; skipped without pg_cron / pg_net)
-- -----------------------------------------------------------------------------
do $outer$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron')
     or not exists (select 1 from pg_available_extensions where name = 'pg_net') then
    raise notice 'pg_cron / pg_net not available: notification schedule not installed';
    return;
  end if;
  create extension if not exists pg_cron;
  create extension if not exists pg_net with schema extensions;
  perform cron.unschedule(jobid) from cron.job where jobname in ('viceboard-notify', 'viceboard-erase-contacts');
  perform cron.schedule(
    'viceboard-notify',
    '*/10 * * * *',
    $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/notify',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cleanup-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cleanup_secret')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 30000
      )
      where exists (select 1 from public.email_outbox where status in ('pending', 'sending') and next_attempt_at <= now());
    $job$
  );
  perform cron.schedule('viceboard-erase-contacts', '41 * * * *', $job$ select public.erase_stale_contacts(); $job$);
end
$outer$;
