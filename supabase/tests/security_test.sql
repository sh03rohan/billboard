-- An ordinary signed-in visitor must not get anywhere, nor an admin's password
-- alone once two-step sign-in is on.
do $$
declare v_admin uuid := gen_random_uuid(); v_user uuid := gen_random_uuid(); f record; t text; n int := 0;
begin
  insert into auth.users (id, email) values (v_admin, 'sec-admin@test.invalid'), (v_user, 'sec-user@test.invalid');
  insert into public.admin_users (user_id) values (v_admin);
  perform set_config('request.jwt.claim.sub', '', true);

  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'aal', 'aal2')::text, true);
  set local role authenticated;
  for f in select p.oid::regprocedure::text as sig, format('select public.%I(%s)', p.proname,
             (select string_agg('null::' || format_type(a.t, null), ',' order by a.i) from unnest(p.proargtypes) with ordinality a(t, i))) as call
             from pg_proc p where pronamespace = 'public'::regnamespace and proname like 'admin\_%' loop
    begin
      execute f.call;
      raise exception 'SECURITY: a visitor could call %', f.sig;
    exception when insufficient_privilege then n := n + 1; end;
  end loop;
  if n < 9 then raise exception 'SECURITY: only % admin functions checked', n; end if;
  foreach t in array array['payments', 'audit_log', 'app_settings', 'ad_feedback', 'admin_users'] loop
    execute format('select count(*) from public.%I', t) into n;
    if n <> 0 then raise exception 'SECURITY: a visitor can read %', t; end if;
  end loop;
  reset role;

  if exists (select 1 from pg_class c, unnest(array['anon', 'authenticated']) r, unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'TRIGGER']) p
              where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and has_table_privilege(r, c.oid, p)) then
    raise exception 'SECURITY: the public API may write to a table';
  end if;
  if exists (select 1 from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity) then
    raise exception 'SECURITY: a table without row security';
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'aal', 'aal1')::text, true);
  if not public.is_admin() then raise exception 'SECURITY: admin without an app is locked out'; end if;
  insert into auth.mfa_factors (user_id, status) values (v_admin, 'unverified');
  if not public.is_admin() then raise exception 'SECURITY: unfinished set-up locks the admin out'; end if;
  update auth.mfa_factors set status = 'verified' where user_id = v_admin;
  if public.is_admin() then raise exception 'SECURITY: password alone still works'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'aal', 'aal2')::text, true);
  if not public.is_admin() then raise exception 'SECURITY: password and code do not work'; end if;
  delete from auth.mfa_factors where user_id = v_admin;
  delete from public.admin_users where user_id = v_admin;
  delete from auth.users where id in (v_admin, v_user);
  perform set_config('request.jwt.claims', '', true);
end $$;
\echo security_test PASSED
