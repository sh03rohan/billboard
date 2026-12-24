-- Switching to rotation failed on Supabase with "UPDATE requires a WHERE clause":
-- its API loads the safeupdate extension. Same function, with that clause.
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
    500000 + (select count(*) from _line b where (b.published, b.id) < (l.published, l.id)))
   where l.id is not null; -- every row: Supabase's API refuses an update without WHERE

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
