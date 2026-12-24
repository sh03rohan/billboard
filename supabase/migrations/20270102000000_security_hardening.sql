-- Two-step sign-in for admins: once an admin has an authenticator app, their
-- password alone is no longer enough for anything, also outside our own page.
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admin_users where user_id = auth.uid())
     and (coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal', 'aal1') = 'aal2'
          or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status::text = 'verified'));
$$;

-- Supabase gives its API roles more rights than anything here uses. The API
-- cannot reach these, but row security does not stop TRUNCATE, so they go.
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
revoke execute on function public.mask_email(text) from public, anon, authenticated;
-- and new tables start closed instead of open
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

alter function public.ad_public_json(public.advertisements) set search_path = public;
alter function public.mark_superseded_at() set search_path = public;
alter function public.mask_email(text) set search_path = public;
alter function public.touch_updated_at() set search_path = public;
