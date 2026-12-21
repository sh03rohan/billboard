-- End-to-end SQL test of the VICEBOARD publication workflow and its security
-- boundaries. Run against a database with supabase_shim.sql + the migration:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/workflow_test.sql
\set ON_ERROR_STOP 1
set client_min_messages = warning;

create or replace function pg_temp.expect_error(p_sql text, p_like text) returns void
language plpgsql as $$
begin
  execute p_sql;
  raise exception 'EXPECTED FAILURE DID NOT HAPPEN: %', p_sql;
exception
  when raise_exception then
    if sqlerrm like 'EXPECTED FAILURE%' then raise; end if;
    if sqlerrm not ilike p_like then raise exception 'wrong error for %: %', p_sql, sqlerrm; end if;
  when others then
    if sqlerrm not ilike p_like then raise exception 'wrong error for %: %', p_sql, sqlerrm; end if;
end $$;
grant execute on function pg_temp.expect_error(text, text) to anon, authenticated, service_role;

-- fixtures -------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000aaaa', 'admin@example.test'),
  ('00000000-0000-0000-0000-00000000bbbb', 'notadmin@example.test');
insert into public.admin_users (user_id, role) values ('00000000-0000-0000-0000-00000000aaaa', 'owner');
update public.app_settings set bkash_number = '01712345678' where id = 1;

-- two submissions as the submit-ad Edge Function (service role) would create them
insert into public.advertisements (id, title, description, media_type, submission_media_path, media_mime,
  media_bytes, media_duration_s, custom_fields, cta_text, website_url, status, submitter_token_hash)
values
  ('11111111-1111-1111-1111-111111111111', 'Dhaka Coffee', 'Fresh roast', 'image', 'x/1.jpg', 'image/jpeg',
   1000, null, '[{"label":"Open","value":"9-5"}]', 'Visit', 'https://example.com', 'pending_payment', public.hash_token('tok-1')),
  ('22222222-2222-2222-2222-222222222222', 'Second Ad', '', 'video', 'x/2.mp4', 'video/mp4',
   5000, 12, '[]', 'Go', null, 'pending_payment', public.hash_token('tok-2'));

-- anonymous visitor ------------------------------------------------------------
set role anon;
select pg_temp.expect_error($q$insert into public.advertisements (title, media_type, submission_media_path, media_mime, media_bytes, submitter_token_hash) values ('x','image','p','image/jpeg',1,'h')$q$, '%permission denied%');
select pg_temp.expect_error($q$update public.billboard_state set updated_at = now()$q$, '%permission denied%');
select pg_temp.expect_error($q$select * from public.payments$q$, '%permission denied%');
select pg_temp.expect_error($q$select submitter_token_hash from public.advertisements$q$, '%permission denied%');
select pg_temp.expect_error($q$select public.publish_advertisement('11111111-1111-1111-1111-111111111111', 'https://x/y.jpg', null, '00000000-0000-0000-0000-00000000aaaa')$q$, '%permission denied%');
select pg_temp.expect_error($q$select public.admin_emergency_reset('x')$q$, '%permission denied%');
do $$ begin
  if (select count(*) from public.advertisements) <> 0 then raise exception 'anon can see unpublished ads'; end if;
  if (public.get_live_billboard()->'advertisement') <> 'null'::jsonb then raise exception 'billboard should be empty'; end if;
end $$;

-- wrong token / malformed trx
select pg_temp.expect_error($q$select public.submit_manual_payment('11111111-1111-1111-1111-111111111111', 'wrong', 'ABC1234567', '01811111111')$q$, '%not found%');
select pg_temp.expect_error($q$select public.submit_manual_payment('11111111-1111-1111-1111-111111111111', 'tok-1', 'bad!', '01811111111')$q$, '%invalid transaction%');
select pg_temp.expect_error($q$select public.submit_manual_payment('11111111-1111-1111-1111-111111111111', 'tok-1', 'ABC1234567', '123')$q$, '%invalid sender%');
-- valid manual payment
select public.submit_manual_payment('11111111-1111-1111-1111-111111111111', 'tok-1', 'abc 1234567', '+8801811111111');
-- replay of the same TrxID on another submission must fail
select pg_temp.expect_error($q$select public.submit_manual_payment('22222222-2222-2222-2222-222222222222', 'tok-2', 'ABC1234567', '01811111111')$q$, '%already been submitted%');
-- paying twice for the same ad must fail
select pg_temp.expect_error($q$select public.submit_manual_payment('11111111-1111-1111-1111-111111111111', 'tok-1', 'ZZZ1234567', '01811111111')$q$, '%not awaiting payment%');
do $$ begin
  if public.get_submission_status('11111111-1111-1111-1111-111111111111', 'tok-1')->>'status' <> 'pending_review' then
    raise exception 'status should be pending_review'; end if;
end $$;
reset role;

-- authenticated non-admin --------------------------------------------------------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000bbbb';
select pg_temp.expect_error($q$select public.admin_review_payment((select gen_random_uuid()), true)$q$, '%admin privileges%');
do $$ begin
  if (select count(*) from public.payments) <> 0 then raise exception 'non-admin can read payments'; end if;
end $$;
reset role;

-- service role cannot publish before payment verification ----------------------
set role service_role;
select pg_temp.expect_error($q$select public.publish_advertisement('11111111-1111-1111-1111-111111111111', 'https://cdn.test/1.jpg', null, '00000000-0000-0000-0000-00000000aaaa')$q$, '%no verified payment%');
select pg_temp.expect_error($q$select public.publish_advertisement('11111111-1111-1111-1111-111111111111', 'https://cdn.test/1.jpg', null, '00000000-0000-0000-0000-00000000bbbb')$q$, '%admin privileges%');
reset role;

-- admin verifies the payment ------------------------------------------------------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000aaaa';
select public.admin_review_payment((select id from public.payments where transaction_id = 'ABC1234567'), true, 'seen in statement');
select pg_temp.expect_error($q$select public.admin_review_payment((select id from public.payments where transaction_id = 'ABC1234567'), true)$q$, '%already verified%');
reset role;

-- publish #1 ------------------------------------------------------------------------
select updated_at as before_ts from public.billboard_state \gset
select pg_sleep(0.05);
set role service_role;
select public.publish_advertisement('11111111-1111-1111-1111-111111111111', 'https://cdn.test/1.jpg', null, '00000000-0000-0000-0000-00000000aaaa');
reset role;
do $$ begin
  if (select active_advertisement_id from public.billboard_state) <> '11111111-1111-1111-1111-111111111111' then
    raise exception 'ad 1 should be live'; end if;
end $$;
select (updated_at > :'before_ts'::timestamptz) as timer_reset from public.billboard_state \gset
\if :timer_reset
\else
  \echo 'timer did not reset' \quit 1
\endif

set role anon;
do $$ begin
  if public.get_live_billboard()->'advertisement'->>'title' <> 'Dhaka Coffee' then raise exception 'live ad not visible'; end if;
  if (select count(*) from public.advertisements) <> 1 then raise exception 'anon should see exactly the live ad'; end if;
end $$;
reset role;

-- ad #2: payment rejected, resubmitted, verified, published (replaces #1) ---------
set role anon;
select public.submit_manual_payment('22222222-2222-2222-2222-222222222222', 'tok-2', 'WRONG12345', '01911111111');
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000aaaa';
select public.admin_review_payment((select id from public.payments where transaction_id = 'WRONG12345'), false, 'not found in statement');
reset role;
set role anon;
select public.submit_manual_payment('22222222-2222-2222-2222-222222222222', 'tok-2', 'RIGHT12345', '01911111111');
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000aaaa';
select public.admin_review_payment((select id from public.payments where transaction_id = 'RIGHT12345'), true, null);
reset role;
set role service_role;
select public.publish_advertisement('22222222-2222-2222-2222-222222222222', 'https://cdn.test/2.mp4', 'https://cdn.test/2.jpg', '00000000-0000-0000-0000-00000000aaaa');
-- re-publishing the same ad must fail (no double publication)
select pg_temp.expect_error($q$select public.publish_advertisement('22222222-2222-2222-2222-222222222222', 'https://cdn.test/2.mp4', null, '00000000-0000-0000-0000-00000000aaaa')$q$, '%not awaiting review%');
reset role;
do $$ begin
  if (select status from public.advertisements where id = '11111111-1111-1111-1111-111111111111') <> 'superseded' then
    raise exception 'ad 1 should be superseded'; end if;
  if (select count(*) from public.advertisements where status = 'published') <> 1 then
    raise exception 'exactly one ad must be published'; end if;
end $$;

-- moderation: remove the live ad, then emergency reset -----------------------------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000aaaa';
select public.admin_remove_advertisement('22222222-2222-2222-2222-222222222222', 'test removal');
do $$ begin
  if (select active_advertisement_id from public.billboard_state) is not null then raise exception 'billboard should be cleared'; end if;
end $$;
select public.admin_emergency_reset('drill');
select public.admin_update_settings('{"max_video_seconds": 45, "submissions_open": false}');
select pg_temp.expect_error($q$select public.admin_update_settings('{"max_video_seconds": 9999}')$q$, '%check constraint%');
reset role;

do $$ begin
  if (select max_video_seconds from public.app_settings) <> 45 then raise exception 'settings not saved'; end if;
  if (select count(*) from public.audit_log) < 8 then raise exception 'audit log incomplete'; end if;
end $$;

\echo 'ALL WORKFLOW TESTS PASSED'
