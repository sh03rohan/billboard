-- rotation: turns by person, new ads next, nothing lost when the mode is switched
\set ON_ERROR_STOP 1
set client_min_messages = warning;
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000e1') on conflict do nothing;
insert into public.admin_users (user_id) values ('00000000-0000-0000-0000-0000000000e1') on conflict do nothing;
delete from public.advertisements;
update public.app_settings set payments_enabled = false, review_all_free = false, billboard_mode = 'single';
update public.rotation_state set lead_ids = '{}', loop_ids = '{}', lead_seconds = '{}', loop_seconds = '{}';

create function pg_temp.make(p text, n int, secs numeric default null) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.advertisements (title, media_type, media_duration_s, submission_media_path, media_mime, media_bytes, status, submitter_token_hash, free_submission, owner_key)
  values (p || n, case when secs is null then 'image' else 'video' end::public.media_kind, secs, 'x', 'image/jpeg', 1, 'pending_review', public.hash_token('t-' || p || n), true, p) returning id into v;
  perform public.publish_free_advertisement(v, 'https://x/' || p || n || '.jpg', null);
  return v;
end $$;
create function pg_temp.line(n int default 1000) returns text language sql as $$
  select string_agg(a.title, ' ' order by u.ord) from public.rotation_upcoming(now()) u join public.advertisements a on a.id = u.ad_id where u.ord <= n $$;
create function pg_temp.skip(s numeric) returns void language sql as $$
  update public.rotation_state set started_at = started_at - make_interval(secs => s::float8) $$;
create function pg_temp.mode(m text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', true);
  perform public.admin_set_billboard_mode(m);
  perform set_config('request.jwt.claim.sub', '', true);
end $$;
create function pg_temp.fails(q text, pattern text) returns void language plpgsql as $$
begin
  execute q; raise exception 'NOT REFUSED: %', q;
exception when others then if sqlerrm like 'NOT REFUSED%' or sqlerrm not ilike pattern then raise; end if;
end $$;

do $$
declare j jsonb; x text; i int; u uuid; before_ids uuid[]; r interval;
begin
  -- single mode is unchanged: the newest replaces the one before
  perform pg_temp.make('S', 1); perform pg_temp.make('S', 2);
  assert (select count(*) from public.advertisements where status = 'published') = 1, 'one live ad in single mode';
  assert (select status from public.advertisements where title = 'S1') = 'superseded', 'the old one was replaced';
  j := public.get_live_billboard();
  assert j->>'mode' = 'single' and j->'advertisement'->>'title' = 'S2' and jsonb_typeof(j->'rotation') = 'null', 'single payload';

  -- only an admin can switch
  perform pg_temp.fails($q$select public.admin_set_billboard_mode('rotation')$q$, '%admin%');
  perform pg_temp.mode('rotation');
  assert pg_temp.line(1) = 'S2', 'the live ad starts the line: ' || pg_temp.line();
  assert (select status from public.advertisements where title = 'S1') = 'superseded', 'replaced ads do not come back';

  -- turns by person; a new ad is next, what is on air keeps playing
  perform pg_temp.skip(3);
  perform pg_temp.make('A', 1);
  assert pg_temp.line(2) = 'S2 A1', 'new ad is next: ' || pg_temp.line();
  assert (select extract(epoch from now() - started_at) from public.rotation_state) = 3, 'current ad is not restarted';
  perform pg_temp.make('A', 2); perform pg_temp.make('A', 3); perform pg_temp.make('B', 1);
  assert pg_temp.line(3) = 'S2 A1 B1', 'one first turn per person at a time: ' || pg_temp.line();
  x := pg_temp.line();
  assert (select count(*) from regexp_matches(x, 'A[123]', 'g')) >= 3 and x like '%A2%' and x like '%A3%', 'all are in: ' || x;
  -- one loop: every person has the same number of turns
  assert (select count(distinct n) from (select count(*) n from public.rotation_state s, unnest(s.loop_ids) q1 join public.advertisements a on a.id = q1 group by owner_key) q) = 1, 'equal turns';

  -- the ad on air according to the clock
  perform pg_temp.skip(7.5);
  assert public.get_live_billboard()->'advertisement'->>'title' = 'A1', 'the clock moves on';
  perform pg_temp.skip(10);
  assert public.get_live_billboard()->'advertisement'->>'title' = 'B1', 'and on';
  perform pg_temp.skip(100000);
  assert public.get_live_billboard()->'advertisement' is not null, 'it never runs out';

  -- 10 people x 10 ads: 100 ads, everyone gets a turn, nobody twice in a row
  for i in 1..10 loop for k in 1..10 loop perform pg_temp.make('P' || i || '_', k); end loop; perform pg_temp.skip(13); end loop;
  j := public.get_live_billboard();
  assert jsonb_array_length(j->'rotation'->'ads') = 105, 'all 105 ads are in the line: ' || jsonb_array_length(j->'rotation'->'ads');
  assert (select count(distinct q1) from public.rotation_state s, unnest(s.loop_ids) q1) = 105, 'the loop contains every ad';
  assert not exists (select 1 from (select owner_key o, lead(owner_key) over (order by ord) nx from public.rotation_state s, unnest(s.loop_ids) with ordinality u(id, ord) join public.advertisements a on a.id = u.id) q where o = nx), 'nobody twice in a row';
  assert not (j->'rotation'->'ads'->0 ? 'owner_key') and j::text not like '%token%', 'nothing private in the public line';

  -- the limit per person is checked by the database itself
  insert into public.advertisements (title, media_type, submission_media_path, media_mime, media_bytes, status, submitter_token_hash, free_submission, owner_key)
  values ('Eleventh', 'image', 'x', 'image/jpeg', 1, 'awaiting_media', 'h', true, 'P1_') returning id into u;
  perform pg_temp.fails(format('update public.advertisements set status = ''pending_review'' where id = %L', u), 'line_full');
  update public.app_settings set billboard_mode = 'single';
  update public.advertisements set status = 'pending_review' where id = u; -- no limit in single mode
  update public.app_settings set billboard_mode = 'rotation';
  delete from public.advertisements where id = u;

  -- videos: whole video up to the limit, never shorter than an image turn
  perform pg_temp.make('V', 1, 4); perform pg_temp.make('W', 1, 12.2); perform pg_temp.make('Y', 1, 58);
  assert (select string_agg(public.rotation_seconds(a, s)::text, ',' order by title) from public.advertisements a, public.app_settings s where title in ('V1', 'W1', 'Y1')) = '10,13,15', 'video turns';

  -- to single and back: nothing is lost, the time in line stands still
  select array_agg(id order by id) into before_ids from public.advertisements where status = 'published';
  update public.advertisements set slot_expires_at = now() + interval '5 hours' where title = 'P3_3';
  perform pg_temp.mode('single');
  j := public.get_live_billboard();
  assert j->'advertisement'->>'title' = 'Y1' and jsonb_typeof(j->'rotation') = 'null', 'the newest stays on screen';
  assert public.get_submission_status((select id from public.advertisements where title = 'P3_3'), 't-P3_3')->>'paused' = 'true', 'others are paused';
  assert public.get_submission_status((select id from public.advertisements where title = 'Y1'), 't-Y1')->>'paused' = 'false', 'the one on screen is not';
  assert public.rotation_sweep() = 0, 'nothing expires while paused';
  perform pg_temp.make('N', 1); perform pg_temp.make('N', 2);
  assert (select status from public.advertisements where title = 'N1') = 'superseded', 'single mode still replaces';
  assert (select status from public.advertisements where title = 'Y1') = 'published', 'an ad with line time left is paused, not lost';
  perform pg_temp.mode('single');
  perform pg_temp.mode('rotation');
  assert (select array_agg(id order by id) from public.advertisements where status = 'published' and title <> 'N2') = before_ids, 'every ad came back';
  assert pg_temp.line(1) = 'N2', 'the single-mode ad is on first';
  select slot_expires_at - now() into r from public.advertisements where title = 'P3_3';
  assert r = interval '5 hours', 'its time stood still: ' || r;
  for i in 1..6 loop perform pg_temp.mode(case i % 2 when 1 then 'single' else 'rotation' end); end loop;
  assert (select count(*) from public.advertisements where status = 'published') = cardinality(before_ids) + 1, 'switching again and again loses nothing';

  -- time over
  update public.advertisements set slot_expires_at = now() - interval '1 second' where title in ('P3_3', 'N2');
  assert public.rotation_sweep() = 2, 'two ads are over';
  assert pg_temp.line() not like '%P3_3 %' and pg_temp.line(1) <> 'N2', 'they left the line';
  j := public.get_submission_status((select id from public.advertisements where title = 'P3_3'), 't-P3_3');
  assert j->>'status' = 'superseded' and j->>'time_over' = 'true', 'status says the time is over';

  -- removing the one on air moves on to the next, without touching the others
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', true);
  select ad_id into u from public.rotation_upcoming(now()) where ord = 1;
  x := (select a.title from public.rotation_upcoming(now()) q join public.advertisements a on a.id = q.ad_id where q.ord = 2);
  perform public.admin_remove_advertisement(u, 'no');
  assert pg_temp.line(1) = x, 'the next one is on: ' || pg_temp.line(1) || ' / ' || x;
  -- turn length changes keep the line
  i := (select count(*) from public.advertisements where status = 'published');
  perform public.admin_update_settings('{"rotation_image_seconds": 8, "billboard_mode": "single"}');
  assert (select billboard_mode from public.app_settings) = 'rotation', 'settings cannot flip the mode by accident';
  assert (select max(q) = 15 and min(q) = 8 from public.rotation_state s, unnest(s.loop_seconds) q), 'new turn length';
  j := public.admin_emergency_reset('stop');
  assert jsonb_array_length(j->'removed') = i, 'reset takes the whole line down';
  assert jsonb_typeof(public.get_live_billboard()->'advertisement') = 'null', 'the billboard is empty';
  assert public.active_ads_of('P1_') = 0 , 'no active ads';
  perform set_config('request.jwt.claim.sub', '', true);
  perform pg_temp.make('Z', 1);
  assert pg_temp.line(1) = 'Z1' and public.active_ads_of('Z') = 1, 'and starts again';
end $$;

set local role anon;
select pg_temp.fails('select * from public.rotation_state', '%permission denied%') \g /dev/null
select pg_temp.fails('select public.rotation_sweep()', '%permission denied%') \g /dev/null
select pg_temp.fails('select owner_key from public.advertisements', '%permission denied%') \g /dev/null
select pg_temp.fails($q$select public.admin_set_billboard_mode('single')$q$, '%permission denied%') \g /dev/null
select public.get_live_billboard() \g /dev/null
reset role;
rollback;
\echo ' rotation_test PASSED'
