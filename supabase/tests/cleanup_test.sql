-- Cleanup selection + safety tests (run after the migrations).
\set ON_ERROR_STOP 1
set client_min_messages = warning;

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000c1', 'cleanup-admin@example.test') on conflict do nothing;
insert into public.admin_users (user_id) values ('00000000-0000-0000-0000-0000000000c1') on conflict do nothing;

-- fixtures: a mix of old and fresh rows in every relevant state
insert into public.advertisements (id, title, media_type, submission_media_path, media_mime, media_bytes, status, submitter_token_hash, created_at, moderated_at)
values
 ('c0000000-0000-0000-0000-000000000001', 'old unfinished upload', 'image', 'a/1.jpg', 'image/jpeg', 1, 'awaiting_media', 'h', now() - interval '30 hours', null),
 ('c0000000-0000-0000-0000-000000000002', 'fresh unfinished upload', 'image', 'a/2.jpg', 'image/jpeg', 1, 'awaiting_media', 'h', now() - interval '2 hours', null),
 ('c0000000-0000-0000-0000-000000000003', 'old unpaid', 'image', 'a/3.jpg', 'image/jpeg', 1, 'pending_payment', 'h', now() - interval '8 days', null),
 ('c0000000-0000-0000-0000-000000000004', 'fresh unpaid', 'image', 'a/4.jpg', 'image/jpeg', 1, 'pending_payment', 'h', now() - interval '2 days', null),
 ('c0000000-0000-0000-0000-000000000005', 'old but in review', 'image', 'a/5.jpg', 'image/jpeg', 1, 'pending_review', 'h', now() - interval '40 days', null),
 ('c0000000-0000-0000-0000-000000000006', 'old rejected', 'image', 'a/6.jpg', 'image/jpeg', 1, 'rejected', 'h', now() - interval '40 days', now() - interval '31 days'),
 ('c0000000-0000-0000-0000-000000000007', 'recent rejected', 'image', 'a/7.jpg', 'image/jpeg', 1, 'rejected', 'h', now() - interval '40 days', now() - interval '3 days');
-- an old unpaid row whose payment was rejected (still abandoned) and one that is
-- "pending_payment" but has a verified payment (must never be deleted)
insert into public.advertisements (id, title, media_type, submission_media_path, media_mime, media_bytes, status, submitter_token_hash, created_at)
values
 ('c0000000-0000-0000-0000-000000000008', 'old unpaid, payment rejected', 'image', 'a/8.jpg', 'image/jpeg', 1, 'pending_payment', 'h', now() - interval '9 days'),
 ('c0000000-0000-0000-0000-000000000009', 'old, verified payment', 'image', 'a/9.jpg', 'image/jpeg', 1, 'pending_payment', 'h', now() - interval '9 days');
insert into public.payments (advertisement_id, amount, provider, transaction_id, payment_status)
values ('c0000000-0000-0000-0000-000000000008', 20, 'bkash_manual', 'REJ0000001', 'rejected'),
       ('c0000000-0000-0000-0000-000000000009', 20, 'bkash_manual', 'VER0000001', 'verified');

-- superseded 31 days ago (trigger stamps superseded_at; backdate it after)
insert into public.advertisements (id, title, media_type, submission_media_path, media_mime, media_bytes, media_url, status, submitter_token_hash, created_at)
values ('c0000000-0000-0000-0000-00000000000a', 'old superseded', 'image', 'a/10.jpg', 'image/jpeg', 1, 'https://x/y.jpg', 'published', 'h', now() - interval '60 days');
update public.advertisements set status = 'superseded' where id = 'c0000000-0000-0000-0000-00000000000a';
do $$ begin
  if (select superseded_at from public.advertisements where id = 'c0000000-0000-0000-0000-00000000000a') is null then
    raise exception 'superseded_at was not stamped'; end if;
end $$;
update public.advertisements set superseded_at = now() - interval '31 days' where id = 'c0000000-0000-0000-0000-00000000000a';

-- only service_role may ask or apply ---------------------------------------------
set role anon;
do $$ begin
  begin perform public.cleanup_candidates(); raise exception 'anon could list cleanup candidates';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
do $$ begin
  begin perform public.apply_cleanup(array['c0000000-0000-0000-0000-000000000003']::uuid[], null); raise exception 'admin user could apply cleanup directly';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- selection ---------------------------------------------------------------------------
set role service_role;
create temp table got as select action, advertisement_id::text as id from public.cleanup_candidates() where advertisement_id::text like 'c0000000%';
reset role;
do $$
declare expected text[] := array[
  'delete_row:c0000000-0000-0000-0000-000000000001',
  'delete_row:c0000000-0000-0000-0000-000000000003',
  'delete_row:c0000000-0000-0000-0000-000000000008',
  'purge_files:c0000000-0000-0000-0000-000000000006',
  'purge_files:c0000000-0000-0000-0000-00000000000a'];
  actual text[];
begin
  select array_agg(action || ':' || id order by action, id) into actual from got;
  if actual is distinct from expected then raise exception 'wrong candidates: %', actual; end if;
end $$;

-- a candidate that changes before apply (gets paid) must survive --------------------
update public.payments set payment_status = 'verified', transaction_id = 'LATE000001' where advertisement_id = 'c0000000-0000-0000-0000-000000000008';
set role service_role;
select public.apply_cleanup(
  array['c0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000008',
        'c0000000-0000-0000-0000-000000000005', 'c0000000-0000-0000-0000-000000000009']::uuid[],  -- 5 and 9 are not candidates
  array['c0000000-0000-0000-0000-000000000006', 'c0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-000000000005']::uuid[]
) as result \gset
reset role;
do $$ begin
  if (select count(*) from public.advertisements where id in ('c0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000003')) <> 0 then
    raise exception 'abandoned rows not deleted'; end if;
  if (select count(*) from public.advertisements where id in ('c0000000-0000-0000-0000-000000000008','c0000000-0000-0000-0000-000000000005','c0000000-0000-0000-0000-000000000009','c0000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000004')) <> 5 then
    raise exception 'a protected row was deleted'; end if;
  if (select count(*) from public.payments where transaction_id = 'REJ0000001') <> 0 and false then null; end if;
  if (select files_purged_at from public.advertisements where id = 'c0000000-0000-0000-0000-000000000006') is null
     or (select files_purged_at from public.advertisements where id = 'c0000000-0000-0000-0000-00000000000a') is null then
    raise exception 'files_purged_at not recorded'; end if;
  if (select files_purged_at from public.advertisements where id = 'c0000000-0000-0000-0000-000000000005') is not null then
    raise exception 'files of an ad in review were marked purged'; end if;
  if (select count(*) from public.audit_log where action like 'cleanup.%') <> 4 then
    raise exception 'expected 4 cleanup audit entries, got %', (select count(*) from public.audit_log where action like 'cleanup.%'); end if;
end $$;
\echo :result
-- second run finds nothing new
set role service_role;
do $$ begin
  if (select count(*) from public.cleanup_candidates() where advertisement_id::text like 'c0000000%') <> 0 then
    raise exception 'second run still has candidates'; end if;
end $$;
reset role;
\echo 'ALL CLEANUP TESTS PASSED'
