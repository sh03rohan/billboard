-- accounts: linking, privacy, limits per account, and who may switch login on
\set ON_ERROR_STOP 1
set client_min_messages = warning;
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000e1'), ('00000000-0000-0000-0000-0000000000a5'), ('00000000-0000-0000-0000-0000000000b5') on conflict do nothing;
insert into public.admin_users (user_id) values ('00000000-0000-0000-0000-0000000000e1') on conflict do nothing;
delete from public.advertisements;
update public.app_settings set payments_enabled = false, review_all_free = false, billboard_mode = 'rotation';
create function pg_temp.be(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', case when u = '' then '' else '00000000-0000-0000-0000-0000000000' || u end, true) $$;
create function pg_temp.make(p text, n int) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.advertisements (title, media_type, submission_media_path, media_mime, media_bytes, status, submitter_token_hash, free_submission, owner_key)
  values (p || n, 'image', 'x', 'image/jpeg', 1, 'pending_review', public.hash_token('t-' || p || n), true, 'dev-' || p) returning id into v;
  perform public.publish_free_advertisement(v, 'https://x/a.jpg', null);
  return v;
end $$;
do $$
declare a uuid; b uuid; c uuid; v bigint; j jsonb;
begin
  a := pg_temp.make('A', 1); b := pg_temp.make('A', 2); c := pg_temp.make('B', 1);
  begin perform public.claim_submissions('[]'); raise exception 'NOT REFUSED'; exception when others then assert sqlerrm like 'sign in%', sqlerrm; end;
  select version into v from public.billboard_state;
  perform pg_temp.be('a5');
  assert public.claim_submissions(jsonb_build_array(jsonb_build_object('id', a, 'token', 't-A1'), jsonb_build_object('id', b, 'token', 'wrong'), jsonb_build_object('id', c, 'token', 't-A1'))) = 1, 'only the ad with the right token';
  assert (select owner_key from public.advertisements where id = a) = 'user:00000000-0000-0000-0000-0000000000a5', 'counts for the account now';
  assert (select version from public.billboard_state) = v + 1, 'open pages hear about the new order';
  assert public.claim_submissions(jsonb_build_array(jsonb_build_object('id', a, 'token', 't-A1'))) = 0, 'twice changes nothing';
  perform pg_temp.be('b5');
  assert public.claim_submissions(jsonb_build_array(jsonb_build_object('id', a, 'token', 't-A1'))) = 0, 'an owned ad cannot be taken over';
  assert public.get_my_submissions() = '[]', 'nobody sees the ads of others';
  perform pg_temp.be('a5');
  j := public.get_my_submissions();
  assert jsonb_array_length(j) = 1 and j->0->>'title' = 'A1' and j->0->>'status' = 'published', 'own ads on any device';
  assert j::text not like '%token%' and j::text not like '%owner_key%', 'nothing private';
  assert public.get_submission_status(a, 't-A1')->>'status' = 'published', 'the tracking link still works';
  assert public.active_ads_of('user:00000000-0000-0000-0000-0000000000a5') = 1, 'limit counts per account';
  begin perform public.admin_update_settings('{"login_required": false}'); raise exception 'NOT REFUSED'; exception when others then assert sqlerrm not like 'NOT%', 'visitors are not admins'; end;
  perform pg_temp.be('e1');
  begin perform public.admin_update_settings('{"login_required": true}'); raise exception 'NOT REFUSED'; exception when check_violation then null; end;
  begin perform public.admin_update_settings('{"google_client_id": "GOCSPX-a-secret"}'); raise exception 'NOT REFUSED'; exception when check_violation then null; end;
  j := public.admin_update_settings('{"google_client_id": " 123-abc.apps.googleusercontent.com ", "login_required": true}');
  assert j->>'login_required' = 'true' and j->>'google_client_id' = '123-abc.apps.googleusercontent.com', 'switched on';
  assert public.admin_update_settings('{"rotation_hours": 24}')->>'login_required' = 'true', 'other settings leave it alone';
  delete from auth.users where id = '00000000-0000-0000-0000-0000000000a5';
  assert (select user_id is null and status = 'published' from public.advertisements where id = a), 'deleting an account keeps its ads';
  assert public.hook_google_signups_only('{"user":{"app_metadata":{"provider":"google"}}}') = '{}', 'google may sign up';
  assert public.hook_google_signups_only('{"user":{"app_metadata":{"provider":"email"}}}') ? 'error' and public.hook_google_signups_only('{}') ? 'error', 'nobody else';
end $$;
set local role anon;
do $$ begin perform public.get_my_submissions(); raise exception 'NOT REFUSED'; exception when insufficient_privilege then null; end $$;
do $$ begin perform public.claim_submissions('[]'); raise exception 'NOT REFUSED'; exception when insufficient_privilege then null; end $$;
do $$ begin perform user_id from public.advertisements; raise exception 'NOT REFUSED'; exception when insufficient_privilege then null; end $$;
reset role;
rollback;
\echo ' accounts_test PASSED'
