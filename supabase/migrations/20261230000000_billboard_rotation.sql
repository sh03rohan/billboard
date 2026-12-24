-- =============================================================================
-- Billboard modes: "single" (a new ad replaces the live one, as before) and
-- "rotation" (every live ad stays in line and they take turns).
--
-- * An ad that is on the billboard, or waiting in line, has status 'published'.
--   In single mode only billboard_state.active_advertisement_id is on air; other
--   published ads are paused rotation ads, kept with the time they had left.
-- * rotation_state holds the play order. Everyone works out the current ad from
--   started_at and the server clock, so all visitors see the same ad:
--     `lead` plays once (what is on now, then brand-new ads),
--     `loop` repeats after it.
-- * The loop takes turns by person, not by ad: someone with 10 ads gets as many
--   turns as someone with one.
-- * All changes lock billboard_state first, like publishing always did.
-- =============================================================================

alter table public.app_settings
  add column if not exists billboard_mode         text not null default 'single' check (billboard_mode in ('single', 'rotation')),
  add column if not exists rotation_image_seconds integer not null default 10 check (rotation_image_seconds between 6 and 30),
  add column if not exists rotation_video_seconds integer not null default 15 check (rotation_video_seconds between 6 and 60),
  add column if not exists rotation_hours         integer not null default 24 check (rotation_hours between 1 and 720),
  add column if not exists rotation_max_per_person integer not null default 10 check (rotation_max_per_person between 1 and 50);

alter table public.advertisements
  -- who submitted it: a hash of a random id kept in the submitter's browser
  add column if not exists owner_key       text,
  -- rotation: when the ad leaves the line (null in single mode)
  add column if not exists slot_expires_at timestamptz,
  -- single mode: the line time this ad still has once rotation is on again
  add column if not exists slot_remaining  interval;
create index if not exists advertisements_owner_idx on public.advertisements (owner_key) where owner_key is not null;
grant select (slot_expires_at, slot_remaining) on public.advertisements to authenticated;

-- several ads can be published at once now; publish_ad_internal keeps single mode single
drop index if exists public.advertisements_one_published;
create index if not exists advertisements_published_idx on public.advertisements (published_at) where status = 'published';

create table if not exists public.rotation_state (
  id           smallint primary key default 1 check (id = 1),
  started_at   timestamptz not null default now(),
  lead_ids     uuid[] not null default '{}',
  lead_seconds integer[] not null default '{}',
  loop_ids     uuid[] not null default '{}',
  loop_seconds integer[] not null default '{}'
);
insert into public.rotation_state (id) values (1) on conflict (id) do nothing;
alter table public.rotation_state enable row level security;
revoke all on public.rotation_state from anon, authenticated;
grant all on public.rotation_state to service_role;

-- how long one turn of this ad lasts: videos play to their end, up to the limit
create or replace function public.rotation_seconds(a public.advertisements, s public.app_settings) returns integer
language sql immutable set search_path = public as $$
  select case when a.media_type = 'video'
              then least(s.rotation_video_seconds, greatest(s.rotation_image_seconds, ceil(a.media_duration_s)::int))
              else s.rotation_image_seconds end;
$$;

-- the ad on air at `p_at` (ord 1) and everything after it, one full loop
create or replace function public.rotation_upcoming(p_at timestamptz)
returns table (ord bigint, ad_id uuid, starts_at timestamptz, from_lead boolean)
language plpgsql stable security definer set search_path = public as $$
declare
  r public.rotation_state;
  v_lead numeric; v_loop numeric; v_t numeric; v_base numeric; v_cycle int;
begin
  select * into r from public.rotation_state where id = 1;
  select coalesce(sum(x), 0) into v_lead from unnest(r.lead_seconds) x;
  select coalesce(sum(x), 0) into v_loop from unnest(r.loop_seconds) x;
  v_t := greatest(0, extract(epoch from p_at - r.started_at));
  if v_t < v_lead then
    v_base := v_lead; v_cycle := 1;
  elsif v_loop > 0 then
    v_base := v_lead + floor((v_t - v_lead) / v_loop) * v_loop; v_cycle := 2;
  else
    return;
  end if;
  return query
  with slots as (
    select u.id, u.secs, true as is_lead, u.i as pos
      from unnest(r.lead_ids, r.lead_seconds) with ordinality u(id, secs, i) where v_t < v_lead
    union all
    select u.id, u.secs, false, cardinality(r.lead_ids) + c.c * cardinality(r.loop_ids) + u.i
      from generate_series(0, v_cycle - 1) c(c), unnest(r.loop_ids, r.loop_seconds) with ordinality u(id, secs, i)
  ), timed as (
    select s.id, s.is_lead, s.pos, s.secs,
           case when v_t < v_lead then 0 else v_base end
             + sum(s.secs) over (order by s.pos) - s.secs as starts
      from slots s
  ), ahead as (
    select t.*, row_number() over (order by t.pos) as n from timed t where t.starts + t.secs > v_t
  )
  select a.n, a.id, r.started_at + make_interval(secs => a.starts::double precision), a.is_lead
    from ahead a
   where v_t < v_lead or a.n <= cardinality(r.loop_ids)
   order by a.n;
end $$;

-- Works out the play order again after the line changed. What is on air now
-- keeps playing. p_new gets the next turn, unless the same person already has a
-- new ad waiting for its first turn. Callers hold the billboard_state lock.
create or replace function public.rotation_rebuild(p_new uuid default null) returns void
language plpgsql security definer set search_path = public set client_min_messages = warning as $$
declare
  s public.app_settings;
  v_cur uuid; v_start timestamptz := now();
  v_lead uuid[]; v_loop uuid[]; v_rounds int;
begin
  select * into s from public.app_settings where id = 1;

  create temp table if not exists _line (id uuid primary key, person text, secs int, published timestamptz, seq bigint, fresh boolean, rank numeric) on commit drop;
  truncate _line;
  insert into _line (id, person, secs, published, seq, fresh)
  select a.id, coalesce(a.owner_key, a.id::text), public.rotation_seconds(a, s), a.published_at,
         u.ord, coalesce(u.fresh, false)
    from public.advertisements a
    left join (select ad_id, min(ord) as ord, bool_or(from_lead and ord > 1) as fresh
                 from public.rotation_upcoming(now()) group by ad_id) u on u.ad_id = a.id
   where a.status = 'published';

  select u.ad_id, u.starts_at into v_cur, v_start
    from public.rotation_upcoming(now()) u join _line l on l.id = u.ad_id where u.ord = 1;
  if v_cur is null then v_start := now(); end if;

  if p_new is not null and p_new is distinct from v_cur and exists (select 1 from _line where id = p_new) then
    if not exists (select 1 from _line f join _line n on n.id = p_new
                    where f.fresh and f.id not in (p_new, coalesce(v_cur, p_new)) and f.person = n.person) then
      update _line set fresh = true, seq = coalesce((select max(seq) from _line where fresh), 0) + 1 where id = p_new;
    end if;
  end if;
  update _line set fresh = false where id = v_cur;

  select array_remove(array[v_cur], null) || coalesce((select array_agg(id order by seq) from _line where fresh), '{}') into v_lead;

  -- soonest first; ads in the lead have just had their turn, so they come last
  update _line l set rank = coalesce(
    (select 1000000 + i from unnest(v_lead) with ordinality u(id, i) where u.id = l.id),
    case when l.id = p_new then 0 end,
    l.seq,
    500000 + (select count(*) from _line b where (b.published, b.id) < (l.published, l.id)));

  select max(n) into v_rounds from (select count(*) n from _line group by person) x;
  select coalesce(array_agg(x.id order by r.r, p.place), '{}') into v_loop
    from generate_series(0, coalesce(v_rounds, 0) - 1) r(r)
    cross join (
      select person, count(*)::int as n,
             row_number() over (order by coalesce(max(rank) filter (where rank >= 1000000), min(rank)), person) as place
        from _line group by person) p
    join (select id, person, (row_number() over (partition by person order by rank, id))::int - 1 as i from _line) x
      on x.person = p.person and x.i = r.r % p.n;

  update public.rotation_state set
    started_at = v_start, lead_ids = v_lead, loop_ids = v_loop,
    lead_seconds = coalesce((select array_agg(l.secs order by u.i) from unnest(v_lead) with ordinality u(id, i) join _line l using (id)), '{}'),
    loop_seconds = coalesce((select array_agg(l.secs order by u.i) from unnest(v_loop) with ordinality u(id, i) join _line l using (id)), '{}')
  where id = 1;
end $$;

-- live billboard ---------------------------------------------------------------
-- `advertisement` is always the ad on air now. In rotation mode `rotation` adds
-- the whole line, so browsers can change ads by themselves.
create or replace function public.get_live_billboard() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  st public.billboard_state; r public.rotation_state; s public.app_settings;
  v_on uuid; v_rot jsonb;
begin
  select * into st from public.billboard_state where id = 1;
  select * into s from public.app_settings where id = 1;
  v_on := st.active_advertisement_id;
  if s.billboard_mode = 'rotation' then
    select * into r from public.rotation_state where id = 1;
    select ad_id into v_on from public.rotation_upcoming(now()) where ord = 1;
    with line as (
      select a.*, row_number() over (order by a.published_at, a.id) - 1 as idx
        from public.advertisements a where a.id = any (r.loop_ids || r.lead_ids)
    )
    select jsonb_build_object(
      'started_at', r.started_at,
      'ads', coalesce((select jsonb_agg(public.ad_public_json(a) || jsonb_build_object(
                         'seconds', public.rotation_seconds(a, s), 'until', a.slot_expires_at) order by l.idx)
                         from line l join public.advertisements a on a.id = l.id), '[]'::jsonb),
      'lead', coalesce((select jsonb_agg(jsonb_build_array(l.idx, u.secs) order by u.i)
                          from unnest(r.lead_ids, r.lead_seconds) with ordinality u(id, secs, i) join line l on l.id = u.id), '[]'::jsonb),
      'loop', coalesce((select jsonb_agg(jsonb_build_array(l.idx, u.secs) order by u.i)
                          from unnest(r.loop_ids, r.loop_seconds) with ordinality u(id, secs, i) join line l on l.id = u.id), '[]'::jsonb)
    ) into v_rot;
  end if;
  return jsonb_build_object(
    'updated_at', st.updated_at,
    'version', st.version,
    'server_now', now(),
    'mode', s.billboard_mode,
    'rotation', v_rot,
    'advertisement', (select public.ad_public_json(a) from public.advertisements a where a.id = v_on and a.status = 'published')
  );
end $$;

-- publishing ---------------------------------------------------------------------
create or replace function public.publish_ad_internal(
  p_ad_id uuid, p_media_url text, p_poster_url text, p_actor uuid, p_action text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  a public.advertisements;
  s public.billboard_state;
  cfg public.app_settings;
  v_previous uuid;
begin
  -- Serialize all publications on the single billboard row.
  select * into s from public.billboard_state where id = 1 for update;
  select * into cfg from public.app_settings where id = 1;
  v_previous := s.active_advertisement_id;
  select * into a from public.advertisements where id = p_ad_id for update;
  if not found then raise exception 'advertisement not found' using errcode = 'P0002'; end if;
  if a.status <> 'pending_review' then
    raise exception 'advertisement is not awaiting review (status: %)', a.status using errcode = 'P0001';
  end if;
  if coalesce(p_media_url, '') !~ '^https?://' then
    raise exception 'invalid media url' using errcode = '22023';
  end if;

  if cfg.billboard_mode = 'single' then
    -- paused rotation ads (they have line time left) are not touched
    update public.advertisements set status = 'superseded'
     where status = 'published' and id <> a.id and slot_remaining is null;
  end if;

  update public.advertisements
     set status = 'published', media_url = p_media_url, poster_url = p_poster_url,
         published_at = clock_timestamp(), moderated_by = p_actor, moderated_at = now(),
         slot_remaining = null,
         slot_expires_at = case when cfg.billboard_mode = 'rotation' then now() + make_interval(hours => cfg.rotation_hours) end
   where id = a.id;

  if cfg.billboard_mode = 'rotation' then
    perform public.rotation_rebuild(a.id);
  end if;

  update public.billboard_state
     set active_advertisement_id = a.id, updated_at = now(), version = version + 1
   where id = 1
  returning * into s;

  insert into public.audit_log (actor, action, target_id, details)
  values (p_actor, p_action, a.id, jsonb_build_object('previous', v_previous, 'mode', cfg.billboard_mode));

  return jsonb_build_object('ok', true, 'updated_at', s.updated_at, 'version', s.version);
end $$;

-- taking ads down ------------------------------------------------------------------
create or replace function public.admin_remove_advertisement(p_ad_id uuid, p_reason text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.advertisements; s public.billboard_state; v_rotation boolean; v_live boolean;
begin
  perform public.assert_admin();
  select * into s from public.billboard_state where id = 1 for update;
  select billboard_mode = 'rotation' into v_rotation from public.app_settings where id = 1;
  select * into a from public.advertisements where id = p_ad_id for update;
  if not found then raise exception 'advertisement not found' using errcode = 'P0002'; end if;
  if a.status not in ('published', 'superseded') then
    raise exception 'only published or superseded advertisements can be removed' using errcode = 'P0001';
  end if;
  v_live := a.status = 'published' and (v_rotation or s.active_advertisement_id is not distinct from a.id);
  update public.advertisements
     set status = 'removed', moderation_note = left(coalesce(p_reason, ''), 500),
         moderated_by = auth.uid(), moderated_at = now()
   where id = a.id;
  if v_rotation then
    if v_live then
      perform public.rotation_rebuild();
      update public.billboard_state
         set active_advertisement_id = nullif(active_advertisement_id, a.id), version = version + 1
       where id = 1;
    end if;
  elsif v_live then
    update public.billboard_state
       set active_advertisement_id = null, updated_at = now(), version = version + 1
     where id = 1;
  end if;
  insert into public.audit_log (actor, action, target_id, details)
  values (auth.uid(), 'ad.removed', a.id, jsonb_build_object('reason', p_reason, 'was_live', v_live));
  return jsonb_build_object('ok', true, 'was_live', v_live);
end $$;

-- everything on air goes; in single mode paused rotation ads are not on air and stay
create or replace function public.admin_emergency_reset(p_reason text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.billboard_state; v_rotation boolean; v_ids uuid[];
begin
  perform public.assert_admin();
  select * into s from public.billboard_state where id = 1 for update;
  select billboard_mode = 'rotation' into v_rotation from public.app_settings where id = 1;
  with gone as (
    update public.advertisements
       set status = 'removed', moderation_note = left('Emergency reset: ' || coalesce(p_reason, ''), 500),
           moderated_by = auth.uid(), moderated_at = now()
     where status = 'published' and (v_rotation or id = s.active_advertisement_id or slot_remaining is null)
    returning id)
  select coalesce(array_agg(id), '{}') into v_ids from gone;
  if v_rotation then perform public.rotation_rebuild(); end if;
  update public.billboard_state
     set active_advertisement_id = null, updated_at = now(), version = version + 1
   where id = 1;
  insert into public.audit_log (actor, action, target_id, details)
  values (auth.uid(), 'billboard.emergency_reset', s.active_advertisement_id, jsonb_build_object('reason', p_reason, 'ads', cardinality(v_ids)));
  return jsonb_build_object('ok', true, 'removed', to_jsonb(v_ids));
end $$;

-- the switch ----------------------------------------------------------------------
create or replace function public.admin_set_billboard_mode(p_mode text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.billboard_state; cfg public.app_settings; v_stay uuid;
begin
  perform public.assert_admin();
  if p_mode is null or p_mode not in ('single', 'rotation') then
    raise exception 'invalid mode' using errcode = '22023';
  end if;
  select * into s from public.billboard_state where id = 1 for update;
  select * into cfg from public.app_settings where id = 1 for update;
  if cfg.billboard_mode = p_mode then return public.get_public_settings(); end if;

  if p_mode = 'rotation' then
    -- the live ad starts the line, paused ads continue where they were
    update public.advertisements
       set slot_expires_at = now() + coalesce(slot_remaining, make_interval(hours => cfg.rotation_hours)), slot_remaining = null
     where status = 'published';
    update public.app_settings set billboard_mode = 'rotation', updated_at = now() where id = 1;
    -- the order from before the break is still stored: put what is on screen in front of it
    update public.rotation_state r set
      started_at = now(),
      lead_ids = array_remove(array[s.active_advertisement_id], null),
      lead_seconds = case when s.active_advertisement_id is null then '{}'::int[] else array[3600] end
     where id = 1;
    perform public.rotation_rebuild();
  else
    perform public.rotation_sweep();
    -- keep the order from this moment for when rotation comes back
    perform public.rotation_rebuild();
    update public.rotation_state set lead_ids = '{}', lead_seconds = '{}' where id = 1;
    update public.advertisements set slot_remaining = greatest(interval '1 minute', slot_expires_at - now()), slot_expires_at = null
     where status = 'published';
    select id into v_stay from public.advertisements where status = 'published' order by published_at desc, id limit 1;
    update public.billboard_state set active_advertisement_id = v_stay where id = 1;
    update public.app_settings set billboard_mode = 'single', updated_at = now() where id = 1;
  end if;
  update public.billboard_state set version = version + 1 where id = 1;
  insert into public.audit_log (actor, action, details) values (auth.uid(), 'billboard.mode_' || p_mode, jsonb_build_object('from', cfg.billboard_mode));
  return public.get_public_settings();
end $$;

-- ads whose time is up leave the line (called every few minutes)
create or replace function public.rotation_sweep() returns integer
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  if not exists (select 1 from public.app_settings where id = 1 and billboard_mode = 'rotation')
     or not exists (select 1 from public.advertisements where status = 'published' and slot_expires_at <= now()) then
    return 0;
  end if;
  perform 1 from public.billboard_state where id = 1 for update;
  if not exists (select 1 from public.app_settings where id = 1 and billboard_mode = 'rotation') then return 0; end if;
  update public.advertisements set status = 'superseded' where status = 'published' and slot_expires_at <= now();
  get diagnostics v = row_count;
  if v > 0 then
    perform public.rotation_rebuild();
    update public.billboard_state b
       set version = version + 1,
           active_advertisement_id = (select a.id from public.advertisements a where a.id = b.active_advertisement_id and a.status = 'published')
     where id = 1;
  end if;
  return v;
end $$;

do $outer$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron not available: rotation sweep not scheduled';
    return;
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'viceboard-rotation';
  perform cron.schedule('viceboard-rotation', '*/5 * * * *', 'select public.rotation_sweep()');
end
$outer$;

-- how many ads this person has on the billboard, in line or on the way there
create or replace function public.active_ads_of(p_owner_key text) returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.advertisements
   where owner_key = p_owner_key and status in ('published', 'pending_review', 'pending_payment');
$$;

-- The limit per person is enforced where an upload becomes a submission, one at a
-- time per person: sending many at the same moment does not get around it.
create or replace function public.enforce_line_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  cfg public.app_settings;
begin
  perform pg_advisory_xact_lock(hashtextextended('line:' || new.owner_key, 0));
  select * into cfg from public.app_settings where id = 1;
  if cfg.billboard_mode = 'rotation' and public.active_ads_of(new.owner_key) >= cfg.rotation_max_per_person then
    raise exception 'line_full' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists advertisements_line_limit on public.advertisements;
create trigger advertisements_line_limit before update of status on public.advertisements
  for each row when (old.status = 'awaiting_media' and new.status in ('pending_review', 'pending_payment') and new.owner_key is not null)
  execute function public.enforce_line_limit();

-- settings -----------------------------------------------------------------------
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
  ) || jsonb_build_object(
    'billboard_mode', billboard_mode,
    'rotation_image_seconds', rotation_image_seconds,
    'rotation_video_seconds', rotation_video_seconds,
    'rotation_hours', rotation_hours,
    'rotation_max_per_person', rotation_max_per_person
  ) from public.app_settings where id = 1;
$$;

-- billboard_mode is deliberately not accepted here: only admin_set_billboard_mode
-- changes it, because the ads have to be moved along with it
create or replace function public.admin_update_settings(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare o public.app_settings; n public.app_settings;
begin
  perform public.assert_admin();
  perform 1 from public.billboard_state where id = 1 for update;
  select * into o from public.app_settings where id = 1;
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
    rotation_image_seconds  = coalesce((p->>'rotation_image_seconds')::int, rotation_image_seconds),
    rotation_video_seconds  = coalesce((p->>'rotation_video_seconds')::int, rotation_video_seconds),
    rotation_hours          = coalesce((p->>'rotation_hours')::int, rotation_hours),
    rotation_max_per_person = coalesce((p->>'rotation_max_per_person')::int, rotation_max_per_person),
    updated_at           = now()
  where id = 1 returning * into n;
  if n.billboard_mode = 'rotation'
     and (o.rotation_image_seconds, o.rotation_video_seconds) is distinct from (n.rotation_image_seconds, n.rotation_video_seconds) then
    perform public.rotation_rebuild();
    update public.billboard_state set version = version + 1 where id = 1;
  end if;
  insert into public.audit_log (actor, action, details) values (auth.uid(), 'settings.updated', p);
  return public.get_public_settings();
end $$;

-- submitter status: say when the time in line ends, and whether the line is paused -----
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
    -- in the rotation line until this time
    'until', case when a.status = 'published' then a.slot_expires_at end,
    -- rotation is switched off for now; the ad keeps its remaining time
    'paused', a.status = 'published' and a.slot_remaining is not null
              and a.id is distinct from (select active_advertisement_id from public.billboard_state where id = 1),
    -- it left because its time was over, not because a newer ad replaced it
    'time_over', a.status = 'superseded' and a.slot_expires_at is not null,
    -- what was on the billboard, so its owner can make a video or picture of it
    'ad', case when a.status in ('published', 'superseded') and a.files_purged_at is null and a.media_url is not null
               then public.ad_public_json(a) else null end,
    'payment', case when p.id is null then null else jsonb_build_object(
      'status', p.payment_status, 'provider', p.provider, 'transaction_id', p.transaction_id,
      'created_at', p.created_at, 'verified_at', p.verified_at) end
  );
end $$;

-- emails: the wording depends on the mode ------------------------------------------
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
                                 jsonb_build_object('note', nullif(new.moderation_note, ''))
                                 || case when new.slot_expires_at is not null then '{"rotation": true}'::jsonb else '{}'::jsonb end);
  end if;
  return null;
end $$;

revoke execute on function public.rotation_seconds(public.advertisements, public.app_settings) from public, anon, authenticated;
revoke execute on function public.rotation_upcoming(timestamptz) from public, anon, authenticated;
revoke execute on function public.rotation_rebuild(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.rotation_sweep() from public, anon, authenticated;
revoke execute on function public.enforce_line_limit() from public, anon, authenticated;
revoke execute on function public.active_ads_of(text) from public, anon, authenticated;
revoke execute on function public.publish_ad_internal(uuid, text, text, uuid, text) from public, anon, authenticated;
revoke execute on function public.admin_set_billboard_mode(text) from public, anon;
revoke execute on function public.ad_status_emails() from public, anon, authenticated;
grant execute on function public.rotation_sweep() to service_role;
grant execute on function public.active_ads_of(text) to service_role;
grant execute on function public.admin_set_billboard_mode(text) to authenticated;
grant execute on function public.get_live_billboard() to anon, authenticated;
grant execute on function public.get_public_settings() to anon, authenticated;
grant execute on function public.admin_update_settings(jsonb) to authenticated;
grant execute on function public.get_submission_status(uuid, text) to anon, authenticated;
