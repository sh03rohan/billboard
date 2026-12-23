-- =============================================================================
-- Community feedback + public message wall
--
-- * ad_feedback holds at most one row per advertisement. The row is created when
--   the feedback popup is shown (claim_feedback_prompt), so the popup appears
--   once per ad on every device, even if it was skipped.
-- * Submitting needs the ad's private token, like every other submitter action.
-- * Something reaches the wall only when the submitter allowed it AND an admin
--   approved it. A table constraint enforces that, not just the functions.
-- * The wall shows the rating, what the person liked and their optional name.
--   Suggestions for improvement are never public.
-- =============================================================================

create table if not exists public.ad_feedback (
  id               uuid primary key default gen_random_uuid(),
  advertisement_id uuid not null unique references public.advertisements (id) on delete cascade,
  prompted_at      timestamptz not null default now(),
  submitted_at     timestamptz,
  rating           text check (rating in ('amazing', 'great', 'okay', 'needs_improvement')),
  liked            text check (char_length(liked) between 1 and 500),
  improve          text check (char_length(improve) between 1 and 500),
  display_name     text check (char_length(display_name) between 1 and 40),
  allow_public     boolean not null default false,
  wall_status      text not null default 'pending' check (wall_status in ('pending', 'approved', 'hidden')),
  reviewed_by      uuid,
  reviewed_at      timestamptz,
  -- an admin deleted the content; the empty row stays so the ad is not asked again
  erased_at        timestamptz,
  constraint ad_feedback_rated check (submitted_at is null or erased_at is not null or rating is not null),
  constraint ad_feedback_wall_consent check (
    wall_status <> 'approved'
    or (allow_public and submitted_at is not null and erased_at is null and rating is not null and liked is not null)
  )
);
create index if not exists ad_feedback_submitted_idx on public.ad_feedback (submitted_at desc) where submitted_at is not null;
create index if not exists ad_feedback_wall_idx on public.ad_feedback (submitted_at desc) where wall_status = 'approved';

alter table public.ad_feedback enable row level security;
drop policy if exists ad_feedback_admin_read on public.ad_feedback;
create policy ad_feedback_admin_read on public.ad_feedback
  for select to authenticated using (public.is_admin());
revoke all on public.ad_feedback from anon, authenticated;
grant select on public.ad_feedback to authenticated;
grant all on public.ad_feedback to service_role;

-- Trims, and drops control and text-direction characters (they could disguise
-- text on the wall). Zero-width joiners stay: Bengali needs them.
create or replace function public.clean_feedback_text(p text) returns text
language sql immutable set search_path = public as $$
  select nullif(regexp_replace(
    regexp_replace(coalesce(p, ''), '[\u0001-\u0009\u000B-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069]', ' ', 'g'),
    '^\s+|\s+$', '', 'g'), '');
$$;

-- true exactly once per live (or just replaced) advertisement
create or replace function public.claim_feedback_prompt(p_ad_id uuid, p_token text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.advertisements
                  where id = p_ad_id and submitter_token_hash = public.hash_token(p_token)
                    and status in ('published', 'superseded')) then
    raise exception 'submission not found' using errcode = 'P0002';
  end if;
  insert into public.ad_feedback (advertisement_id) values (p_ad_id)
  on conflict (advertisement_id) do nothing;
  return found;
end $$;

create or replace function public.submit_feedback(
  p_ad_id uuid, p_token text, p_rating text, p_liked text, p_improve text,
  p_display_name text, p_allow_public boolean
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_liked   text := public.clean_feedback_text(p_liked);
  v_improve text := public.clean_feedback_text(p_improve);
  v_name    text := public.clean_feedback_text(replace(p_display_name, E'\n', ' '));
  v_public  boolean := coalesce(p_allow_public, false) and v_liked is not null;
begin
  if not exists (select 1 from public.advertisements
                  where id = p_ad_id and submitter_token_hash = public.hash_token(p_token)
                    and status in ('published', 'superseded')) then
    raise exception 'submission not found' using errcode = 'P0002';
  end if;
  if p_rating is null or p_rating not in ('amazing', 'great', 'okay', 'needs_improvement') then
    raise exception 'invalid rating' using errcode = '22023';
  end if;
  if char_length(v_liked) > 500 or char_length(v_improve) > 500 or char_length(v_name) > 40 then
    raise exception 'feedback is too long' using errcode = '22023';
  end if;
  insert into public.ad_feedback as f
         (advertisement_id, submitted_at, rating, liked, improve, display_name, allow_public)
  values (p_ad_id, now(), p_rating, v_liked, v_improve, case when v_public then v_name end, v_public)
  on conflict (advertisement_id) do update
     set submitted_at = excluded.submitted_at, rating = excluded.rating, liked = excluded.liked,
         improve = excluded.improve, display_name = excluded.display_name, allow_public = excluded.allow_public
   where f.submitted_at is null and f.erased_at is null;
  if not found then
    raise exception 'feedback was already sent' using errcode = 'P0001';
  end if;
end $$;

-- what everyone may read: no ad id, no suggestions, no review data
create or replace function public.get_message_wall() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', w.id, 'rating', w.rating, 'message', w.liked,
           'name', w.display_name, 'date', w.submitted_at::date) order by w.submitted_at desc), '[]'::jsonb)
    from (select * from public.ad_feedback
           where wall_status = 'approved' and allow_public and erased_at is null
           order by submitted_at desc limit 100) w;
$$;

create or replace function public.admin_review_feedback(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare f public.ad_feedback;
begin
  perform public.assert_admin();
  if p_status is null or p_status not in ('pending', 'approved', 'hidden') then
    raise exception 'invalid status' using errcode = '22023';
  end if;
  select * into f from public.ad_feedback
   where id = p_id and submitted_at is not null and erased_at is null for update;
  if not found then raise exception 'feedback not found' using errcode = 'P0002'; end if;
  if p_status = 'approved' and not (f.allow_public and f.liked is not null) then
    raise exception 'the submitter did not allow public display' using errcode = 'P0001';
  end if;
  update public.ad_feedback set wall_status = p_status, reviewed_by = auth.uid(), reviewed_at = now() where id = p_id;
  insert into public.audit_log (actor, action, target_id) values (auth.uid(), 'feedback.' || p_status, p_id);
end $$;

create or replace function public.admin_delete_feedback(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_admin();
  update public.ad_feedback
     set rating = null, liked = null, improve = null, display_name = null, allow_public = false,
         wall_status = 'hidden', erased_at = now(), reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_id and submitted_at is not null and erased_at is null;
  if not found then raise exception 'feedback not found' using errcode = 'P0002'; end if;
  insert into public.audit_log (actor, action, target_id) values (auth.uid(), 'feedback.deleted', p_id);
end $$;

revoke execute on function public.clean_feedback_text(text) from public, anon, authenticated;
revoke execute on function public.claim_feedback_prompt(uuid, text) from public;
revoke execute on function public.submit_feedback(uuid, text, text, text, text, text, boolean) from public;
revoke execute on function public.get_message_wall() from public;
revoke execute on function public.admin_review_feedback(uuid, text) from public, anon;
revoke execute on function public.admin_delete_feedback(uuid) from public, anon;
grant execute on function public.claim_feedback_prompt(uuid, text) to anon, authenticated;
grant execute on function public.submit_feedback(uuid, text, text, text, text, text, boolean) to anon, authenticated;
grant execute on function public.get_message_wall() to anon, authenticated;
grant execute on function public.admin_review_feedback(uuid, text) to authenticated;
grant execute on function public.admin_delete_feedback(uuid) to authenticated;
