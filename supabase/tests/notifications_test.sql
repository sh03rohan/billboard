-- Email notification queue tests (run after the migrations).
\set ON_ERROR_STOP 1
set client_min_messages = warning;

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000e1', 'mail-admin@example.test') on conflict do nothing;
insert into public.admin_users (user_id) values ('00000000-0000-0000-0000-0000000000e1') on conflict do nothing;

-- ad A wants emails, ad B does not
insert into public.advertisements (id, title, media_type, submission_media_path, media_mime, media_bytes, status, submitter_token_hash)
values ('e0000000-0000-0000-0000-00000000000a', 'with email', 'image', 'e/a.jpg', 'image/jpeg', 1, 'awaiting_media', 'h'),
       ('e0000000-0000-0000-0000-00000000000b', 'no email', 'image', 'e/b.jpg', 'image/jpeg', 1, 'awaiting_media', 'h');
insert into public.ad_contacts (advertisement_id, email) values ('e0000000-0000-0000-0000-00000000000a', 'buyer@example.com');
insert into public.email_outbox (advertisement_id, kind, dedupe, status, payload)
values ('e0000000-0000-0000-0000-00000000000a', 'received', 'received', 'waiting', '{"tracking_url":"https://x/track/a#tok"}');

create or replace function pg_temp.kinds(p uuid) returns text language sql as $$
  select coalesce(string_agg(kind || ':' || status, ',' order by id), '') from public.email_outbox where advertisement_id = p
$$;
create or replace function pg_temp.expect(got text, want text, what text) returns void language plpgsql as $$
begin if got is distinct from want then raise exception '%: expected [%], got [%]', what, want, got; end if; end $$;

-- the "received" email waits for the upload, then becomes due
select pg_temp.expect(pg_temp.kinds('e0000000-0000-0000-0000-00000000000a'), 'received:waiting', 'before upload');
update public.advertisements set status = 'pending_payment' where id::text like 'e0000000%';
select pg_temp.expect(pg_temp.kinds('e0000000-0000-0000-0000-00000000000a'), 'received:pending', 'after upload');

-- a rejected payment (twice: each one gets its own email), then a verified one
insert into public.payments (id, advertisement_id, amount, provider, transaction_id, payment_status)
values ('e1000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-00000000000a', 20, 'bkash_manual', 'EMLREJ0001', 'pending'),
       ('e1000000-0000-0000-0000-0000000000b1', 'e0000000-0000-0000-0000-00000000000b', 20, 'bkash_manual', 'EMLREJ00B1', 'pending');
update public.payments set payment_status = 'rejected',
       verification_data = '{"manual_review":{"note":"amount was 10"}}' where id::text like 'e1000000%';
insert into public.payments (id, advertisement_id, amount, provider, transaction_id, payment_status)
values ('e1000000-0000-0000-0000-000000000002', 'e0000000-0000-0000-0000-00000000000a', 20, 'bkash_manual', 'EMLREJ0002', 'pending');
update public.payments set payment_status = 'rejected' where id = 'e1000000-0000-0000-0000-000000000002';
insert into public.payments (id, advertisement_id, amount, provider, transaction_id, payment_status)
values ('e1000000-0000-0000-0000-000000000003', 'e0000000-0000-0000-0000-00000000000a', 20, 'bkash_manual', 'EMLVER0003', 'pending');
update public.payments set payment_status = 'verified', verified_at = now() where id = 'e1000000-0000-0000-0000-000000000003';
-- re-saving the same status does not queue again
update public.payments set payment_status = 'verified' where id = 'e1000000-0000-0000-0000-000000000003';
select pg_temp.expect(pg_temp.kinds('e0000000-0000-0000-0000-00000000000a'),
  'received:pending,payment_rejected:pending,payment_rejected:pending,payment_verified:pending', 'payments');
select pg_temp.expect((select payload->>'note' from public.email_outbox
                        where dedupe = 'payment_rejected:e1000000-0000-0000-0000-000000000001'), 'amount was 10', 'rejection note');

-- moderation: published, then superseded; B (no address) never queues anything
update public.advertisements set status = 'pending_review' where id::text like 'e0000000%';
update public.advertisements set status = 'published', media_url = 'https://x/a.jpg' where id = 'e0000000-0000-0000-0000-00000000000a';
update public.advertisements set status = 'superseded' where id = 'e0000000-0000-0000-0000-00000000000a';
update public.advertisements set status = 'rejected', moderation_note = 'blurry' where id = 'e0000000-0000-0000-0000-00000000000b';
select pg_temp.expect(pg_temp.kinds('e0000000-0000-0000-0000-00000000000a'),
  'received:pending,payment_rejected:pending,payment_rejected:pending,payment_verified:pending,published:pending,superseded:pending', 'moderation');
select pg_temp.expect(pg_temp.kinds('e0000000-0000-0000-0000-00000000000b'), '', 'no address, no emails');

-- visitors and admins cannot read addresses or the queue directly ----------------------
set role anon;
do $$ begin
  begin perform 1 from public.ad_contacts; raise exception 'anon read ad_contacts'; exception when insufficient_privilege then null; end;
  begin perform 1 from public.email_outbox; raise exception 'anon read email_outbox'; exception when insufficient_privilege then null; end;
  begin perform public.claim_emails(5); raise exception 'anon claimed emails'; exception when insufficient_privilege then null; end;
  begin perform public.admin_email_status(array['e0000000-0000-0000-0000-00000000000a']::uuid[]); raise exception 'anon read email status';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
do $$ begin
  begin perform 1 from public.ad_contacts; raise exception 'admin read ad_contacts directly'; exception when insufficient_privilege then null; end;
  begin perform public.claim_emails(5); raise exception 'admin claimed emails'; exception when insufficient_privilege then null; end;
end $$;
-- ...but see a masked address and the delivery status through the admin RPC
select pg_temp.expect((select string_agg(distinct email_masked, ',') from public.admin_email_status(array['e0000000-0000-0000-0000-00000000000a']::uuid[])),
  'b***@example.com', 'masked address');
reset role;
set request.jwt.claim.sub = '';

-- sending: claim, outcomes, lease, daily count ------------------------------------------
set role service_role;
create temp table c1 as select * from public.claim_emails(3);
select pg_temp.expect((select count(*)::text from c1), '3', 'claim limit');
select pg_temp.expect((select string_agg(kind, ',' order by id) from c1), 'received,payment_rejected,payment_rejected', 'claim order');
select pg_temp.expect((select payload->>'tracking_url' from c1 where kind = 'received'), 'https://x/track/a#tok', 'payload in claim');
select pg_temp.expect((select string_agg(distinct email, ',') from c1), 'buyer@example.com', 'address in claim');
-- claimed rows are leased: a second claim does not see them
create temp table c2 as select * from public.claim_emails(50);
select pg_temp.expect((select count(*)::text from c2), '3', 'lease hides claimed rows');
select public.complete_email(id, 'sent', null, 'prov-' || id) from c1 where kind = 'received';
select public.complete_email(id, 'retry', 'timeout') from c1 where kind = 'payment_rejected';
select public.complete_email(id, 'failed', '422 invalid address') from c2 where kind = 'payment_verified';
select public.complete_email(id, 'defer', 'daily quota', null, now() + interval '1 day') from c2 where kind = 'published';
reset role;
select pg_temp.expect((select status || '/' || (payload = '{}'::jsonb)::text from public.email_outbox where kind = 'received'
                        and advertisement_id = 'e0000000-0000-0000-0000-00000000000a'), 'sent/true', 'sent clears payload');
select pg_temp.expect((select string_agg(distinct status, ',') from public.email_outbox where kind = 'payment_rejected'
                        and advertisement_id = 'e0000000-0000-0000-0000-00000000000a'), 'pending', 'retry goes back to pending');
select pg_temp.expect((select (next_attempt_at > now())::text from public.email_outbox where kind = 'payment_rejected'
                        and advertisement_id = 'e0000000-0000-0000-0000-00000000000a' limit 1), 'true', 'retry is backed off');
select pg_temp.expect((select status || '/' || attempts from public.email_outbox where kind = 'published'
                        and advertisement_id = 'e0000000-0000-0000-0000-00000000000a'), 'pending/0', 'defer is not an attempt');
select pg_temp.expect((select status from public.email_outbox where kind = 'payment_verified'
                        and advertisement_id = 'e0000000-0000-0000-0000-00000000000a'), 'failed', 'permanent failure');
set role service_role;
select pg_temp.expect(public.emails_sent_since(now() - interval '1 day')::text, '1', 'daily count');
reset role;

-- an admin can send failed emails again
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select pg_temp.expect(public.admin_retry_emails('e0000000-0000-0000-0000-00000000000a')::text, '1', 'admin retry count');
reset role;
set request.jwt.claim.sub = '';
select pg_temp.expect((select status from public.email_outbox where kind = 'payment_verified'
                        and advertisement_id = 'e0000000-0000-0000-0000-00000000000a'), 'pending', 'retried');

-- retention: the address is erased once the history is older than file_retention_days
update public.advertisements set superseded_at = now() - interval '31 days' where id = 'e0000000-0000-0000-0000-00000000000a';
set role service_role;
select pg_temp.expect(public.erase_stale_contacts()::text, '1', 'erased contacts');
reset role;
select pg_temp.expect((select count(*)::text from public.ad_contacts where advertisement_id = 'e0000000-0000-0000-0000-00000000000a'), '0', 'address gone');
select pg_temp.expect((select count(*)::text from public.email_outbox where advertisement_id = 'e0000000-0000-0000-0000-00000000000a'
                        and (payload <> '{}'::jsonb or status in ('waiting', 'pending', 'sending'))), '0', 'queue cleaned');

-- deleting a submission removes its address and queue
delete from public.advertisements where id::text like 'e0000000%';
select pg_temp.expect((select count(*)::text from public.email_outbox where advertisement_id::text like 'e0000000%'), '0', 'cascade');

select 'notifications_test PASSED';
