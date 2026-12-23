-- one feedback per ad, only with the private token; public only with consent AND approval
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000f1'), ('00000000-0000-0000-0000-0000000000f2') on conflict do nothing;
insert into public.admin_users (user_id, role) values ('00000000-0000-0000-0000-0000000000f1', 'owner') on conflict do nothing;
insert into public.advertisements (id, title, media_type, submission_media_path, media_mime, media_bytes, media_url, status, submitter_token_hash)
select ('00000000-0000-0000-0000-00000000fb0' || n)::uuid, 'Ad ' || n, 'image', 'x/a.jpg', 'image/jpeg', 1, 'https://example.com/a.jpg',
       (case n when 1 then 'published' when 4 then 'pending_review' else 'superseded' end)::public.ad_status, public.hash_token('token-' || n)
  from generate_series(1, 4) n;

create function pg_temp.fails(q text, pattern text) returns void language plpgsql as $$
begin
  execute q;
  raise exception 'NOT REFUSED: %', q;
exception when others then
  if sqlerrm like 'NOT REFUSED%' or sqlerrm not ilike pattern then raise; end if;
end $$;

-- visitor
set local role anon;
do $$
declare a1 uuid := '00000000-0000-0000-0000-00000000fb01'; a2 uuid := '00000000-0000-0000-0000-00000000fb02'; a3 uuid := '00000000-0000-0000-0000-00000000fb03';
begin
  perform pg_temp.fails($q$select * from public.ad_feedback$q$, '%permission denied%');
  perform pg_temp.fails($q$insert into public.ad_feedback (advertisement_id) values ('00000000-0000-0000-0000-00000000fb01')$q$, '%permission denied%');
  perform pg_temp.fails($q$select public.claim_feedback_prompt('00000000-0000-0000-0000-00000000fb01', 'wrong')$q$, '%not found%');
  perform pg_temp.fails($q$select public.claim_feedback_prompt('00000000-0000-0000-0000-00000000fb04', 'token-4')$q$, '%not found%');
  perform pg_temp.fails($q$select public.submit_feedback('00000000-0000-0000-0000-00000000fb04', 'token-4', 'great', null, null, null, false)$q$, '%not found%');
  perform pg_temp.fails($q$select public.submit_feedback('00000000-0000-0000-0000-00000000fb01', 'wrong', 'great', null, null, null, false)$q$, '%not found%');
  assert public.claim_feedback_prompt(a1, 'token-1'), 'first claim shows the popup';
  assert not public.claim_feedback_prompt(a1, 'token-1'), 'second claim does not';
  perform pg_temp.fails($q$select public.submit_feedback('00000000-0000-0000-0000-00000000fb01', 'token-1', 'superb', null, null, null, false)$q$, '%invalid rating%');
  perform pg_temp.fails(format($q$select public.submit_feedback('00000000-0000-0000-0000-00000000fb01', 'token-1', 'great', %L, null, null, false)$q$, repeat('x', 501)), '%too long%');
  perform public.submit_feedback(a1, 'token-1', 'amazing', E'  Loved the city \u202Eevil ', 'secret suggestion', E'Ra\nhim', true);
  perform pg_temp.fails($q$select public.submit_feedback('00000000-0000-0000-0000-00000000fb01', 'token-1', 'okay', 'again', null, null, true)$q$, '%already sent%');
  -- without a prompt first, and without consent: the name is not kept
  perform public.submit_feedback(a2, 'token-2', 'great', 'private words', null, 'Karim', false);
  -- consent without a message has nothing to show
  perform public.submit_feedback(a3, 'token-3', 'okay', '   ', 'x', null, true);
  assert public.get_message_wall() = '[]'::jsonb, 'nothing is public before approval';
  perform pg_temp.fails($q$select public.admin_review_feedback(gen_random_uuid(), 'approved')$q$, '%permission denied%');
  perform pg_temp.fails($q$select public.admin_delete_feedback(gen_random_uuid())$q$, '%permission denied%');
end $$;

-- a signed-in account that is not an admin
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', true) \g /dev/null
do $$ begin
  assert (select count(*) from public.ad_feedback) = 0, 'non-admins see no rows';
  perform pg_temp.fails($q$select public.admin_review_feedback(gen_random_uuid(), 'approved')$q$, '%admin%');
  perform pg_temp.fails($q$select public.admin_delete_feedback(gen_random_uuid())$q$, '%admin%');
end $$;

-- admin
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', true) \g /dev/null
do $$
declare f1 public.ad_feedback; f2 public.ad_feedback; w jsonb;
begin
  select * into f1 from public.ad_feedback where advertisement_id = '00000000-0000-0000-0000-00000000fb01';
  select * into f2 from public.ad_feedback where advertisement_id = '00000000-0000-0000-0000-00000000fb02';
  assert f1.liked = 'Loved the city  evil', 'text is cleaned: ' || f1.liked;
  assert f1.display_name = 'Ra him' and f2.display_name is null, 'names';
  assert not (select allow_public from public.ad_feedback where advertisement_id = '00000000-0000-0000-0000-00000000fb03'), 'no message, no consent';
  perform pg_temp.fails(format('select public.admin_review_feedback(%L, ''approved'')', f2.id), '%did not allow%');
  perform pg_temp.fails(format('update public.ad_feedback set wall_status = ''approved'' where id = %L', f1.id), '%permission denied%');
  perform public.admin_review_feedback(f1.id, 'approved');
  w := public.get_message_wall();
  assert jsonb_array_length(w) = 1 and w->0->>'message' = f1.liked and w->0->>'name' = 'Ra him', 'approved message is public';
  assert w::text not like '%suggestion%' and not (w->0 ? 'advertisement_id'), 'suggestions and ad ids stay private';
  perform public.admin_review_feedback(f1.id, 'hidden');
  assert public.get_message_wall() = '[]'::jsonb, 'hidden again';
  perform public.admin_review_feedback(f1.id, 'approved');
  perform public.admin_delete_feedback(f1.id);
  assert public.get_message_wall() = '[]'::jsonb, 'deleted';
  perform pg_temp.fails(format('select public.admin_review_feedback(%L, ''approved'')', f1.id), '%not found%');
end $$;

-- deleted feedback does not bring the popup back
set local role anon;
do $$ begin
  assert not public.claim_feedback_prompt('00000000-0000-0000-0000-00000000fb01', 'token-1'), 'not asked again';
  perform pg_temp.fails($q$select public.submit_feedback('00000000-0000-0000-0000-00000000fb01', 'token-1', 'great', 'x', null, null, true)$q$, '%already sent%');
end $$;

-- the constraint holds even for direct writes with full rights
reset role;
select pg_temp.fails($q$update public.ad_feedback set wall_status = 'approved' where advertisement_id = '00000000-0000-0000-0000-00000000fb02'$q$, '%wall_consent%') \g /dev/null
do $$ begin raise notice 'FEEDBACK TEST PASSED'; end $$;
rollback;
