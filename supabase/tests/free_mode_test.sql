-- Free mode + screening tests (run after the migrations).
\set ON_ERROR_STOP 1
set client_min_messages = warning;

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1', 'free-admin@example.test') on conflict do nothing;
insert into public.admin_users (user_id) values ('00000000-0000-0000-0000-0000000000f1') on conflict do nothing;
create or replace function pg_temp.expect(got text, want text, what text) returns void language plpgsql as $$
begin if got is distinct from want then raise exception '%: expected [%], got [%]', what, want, got; end if; end $$;
create or replace function pg_temp.fails(sql text, what text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then return; end;
  raise exception '% should have failed', what;
end $$;

-- settings: admin toggles payments and manual review; visitors see them
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
select pg_temp.expect((public.admin_update_settings('{"payments_enabled": false}'::jsonb))->>'payments_enabled', 'false', 'admin turns payments off');
reset role;
set request.jwt.claim.sub = '';
set role anon;
select pg_temp.expect((public.get_public_settings())->>'payments_enabled', 'false', 'visitors see payments off');
select pg_temp.expect((public.get_public_settings())->>'review_all_free', 'false', 'visitors see review flag');
select pg_temp.fails($q$select public.admin_update_settings('{"payments_enabled": true}'::jsonb)$q$, 'anon changing settings');
reset role;

-- a clean free ad (F1), a flagged free ad (F2), a paid ad without payment (P1)
insert into public.advertisements (id, title, media_type, submission_media_path, media_mime, media_bytes, status, submitter_token_hash, free_submission, review_reasons)
values ('f0000000-0000-0000-0000-000000000001', 'clean free', 'image', 'f/1.jpg', 'image/jpeg', 1, 'pending_review', public.hash_token('tok-free-1-xxxxxxxxxxxx'), true, '[]'),
       ('f0000000-0000-0000-0000-000000000002', 'flagged free', 'image', 'f/2.jpg', 'image/jpeg', 1, 'pending_review', public.hash_token('tok-free-2-xxxxxxxxxxxx'), true,
        '[{"category":"abusive","field":"description","term":"khanki"}]'),
       ('f0000000-0000-0000-0000-000000000003', 'paid, unpaid', 'image', 'f/3.jpg', 'image/jpeg', 1, 'pending_review', 'h', false, '[]');

-- the automatic path is service_role only
set role anon;
select pg_temp.fails($q$select public.publish_free_advertisement('f0000000-0000-0000-0000-000000000001', 'https://x/1.jpg', null)$q$, 'anon auto-publish');
reset role;
set role authenticated;
select pg_temp.fails($q$select public.publish_free_advertisement('f0000000-0000-0000-0000-000000000001', 'https://x/1.jpg', null)$q$, 'user auto-publish');
select pg_temp.fails($q$select public.publish_ad_internal('f0000000-0000-0000-0000-000000000001', 'https://x/1.jpg', null, null, 'x')$q$, 'user calling internal publish');
reset role;

set role service_role;
-- flagged and paid ads can't take the automatic path
select pg_temp.fails($q$select public.publish_free_advertisement('f0000000-0000-0000-0000-000000000002', 'https://x/2.jpg', null)$q$, 'auto-publishing a flagged ad');
select pg_temp.fails($q$select public.publish_free_advertisement('f0000000-0000-0000-0000-000000000003', 'https://x/3.jpg', null)$q$, 'auto-publishing a paid ad');
-- clean free ad goes live with no admin
select public.publish_free_advertisement('f0000000-0000-0000-0000-000000000001', 'https://x/1.jpg', null);
reset role;
select pg_temp.expect((select status::text || '/' || coalesce(moderated_by::text, 'nobody') from public.advertisements where id = 'f0000000-0000-0000-0000-000000000001'), 'published/nobody', 'clean free ad live');
select pg_temp.expect((select active_advertisement_id::text from public.billboard_state), 'f0000000-0000-0000-0000-000000000001', 'billboard points at it');
select pg_temp.expect((select action from public.audit_log where target_id = 'f0000000-0000-0000-0000-000000000001' order by id desc limit 1), 'ad.published_auto', 'audit entry');

-- admins can approve the flagged free ad without any payment; the paid one still needs one
set role service_role;
select public.publish_advertisement('f0000000-0000-0000-0000-000000000002', 'https://x/2.jpg', null, '00000000-0000-0000-0000-0000000000f1');
select pg_temp.fails($q$select public.publish_advertisement('f0000000-0000-0000-0000-000000000003', 'https://x/3.jpg', null, '00000000-0000-0000-0000-0000000000f1')$q$, 'publishing an unpaid paid ad');
reset role;
select pg_temp.expect((select status::text from public.advertisements where id = 'f0000000-0000-0000-0000-000000000002'), 'published', 'flagged free ad approved');
select pg_temp.expect((select status::text from public.advertisements where id = 'f0000000-0000-0000-0000-000000000001'), 'superseded', 'previous ad replaced');

-- "review every free ad" blocks the automatic path even for clean ads
update public.app_settings set review_all_free = true where id = 1;
insert into public.advertisements (id, title, media_type, submission_media_path, media_mime, media_bytes, status, submitter_token_hash, free_submission)
values ('f0000000-0000-0000-0000-000000000004', 'clean, manual mode', 'image', 'f/4.jpg', 'image/jpeg', 1, 'pending_review', public.hash_token('tok-free-4-xxxxxxxxxxxx'), true);
set role service_role;
select pg_temp.fails($q$select public.publish_free_advertisement('f0000000-0000-0000-0000-000000000004', 'https://x/4.jpg', null)$q$, 'auto-publish in manual mode');
reset role;
update public.app_settings set review_all_free = false, payments_enabled = true where id = 1;

-- the submitter sees why it waits (category + field), never the matched word
update public.advertisements set status = 'pending_review', review_reasons = '[{"category":"sexual","field":"title","term":"porn"}]'
 where id = 'f0000000-0000-0000-0000-000000000004';
set role anon;
select pg_temp.expect((public.get_submission_status('f0000000-0000-0000-0000-000000000004', 'tok-free-4-xxxxxxxxxxxx'))->>'review_reasons',
  '[{"field": "title", "category": "sexual"}]', 'reasons for the submitter');
select pg_temp.expect((public.get_submission_status('f0000000-0000-0000-0000-000000000004', 'tok-free-4-xxxxxxxxxxxx'))->>'free', 'true', 'free flag');
reset role;

-- the "received" email becomes due when a free ad skips pending_payment
insert into public.advertisements (id, title, media_type, submission_media_path, media_mime, media_bytes, status, submitter_token_hash, free_submission)
values ('f0000000-0000-0000-0000-000000000005', 'free with email', 'image', 'f/5.jpg', 'image/jpeg', 1, 'awaiting_media', 'h', true);
insert into public.ad_contacts values ('f0000000-0000-0000-0000-000000000005', 'free@example.com');
insert into public.email_outbox (advertisement_id, kind, dedupe, status, payload) values ('f0000000-0000-0000-0000-000000000005', 'received', 'received', 'waiting', '{"free":true}');
update public.advertisements set status = 'pending_review' where id = 'f0000000-0000-0000-0000-000000000005';
select pg_temp.expect((select status from public.email_outbox where advertisement_id = 'f0000000-0000-0000-0000-000000000005'), 'pending', 'received email due for free ad');

-- clean up so other tests see a normal billboard
update public.billboard_state set active_advertisement_id = null where id = 1;
delete from public.advertisements where id::text like 'f0000000%';
select 'free_mode_test PASSED';
