-- the holder of the private token gets their own published ad back, nobody else does
begin;
do $$
declare v uuid; j jsonb; st text;
begin
  insert into public.advertisements (title, description, media_type, submission_media_path, media_mime, media_bytes, media_url, status, submitter_token_hash)
  values ('Own ad', 'text', 'image', 'x/a.jpg', 'image/jpeg', 1, 'https://example.com/a.jpg', 'published', public.hash_token('secret-token-secret-token')) returning id into v;
  j := public.get_submission_status(v, 'secret-token-secret-token');
  assert j->'ad'->>'media_url' = 'https://example.com/a.jpg', 'published ad is returned';
  assert not (j->'ad' ? 'submitter_token_hash') and not (j->'ad' ? 'submitter_email'), 'no private columns';
  update public.advertisements set status = 'superseded' where id = v;
  assert jsonb_typeof(public.get_submission_status(v, 'secret-token-secret-token')->'ad') = 'object', 'replaced ad is returned';
  update public.advertisements set files_purged_at = now() where id = v;
  assert jsonb_typeof(public.get_submission_status(v, 'secret-token-secret-token')->'ad') = 'null', 'nothing once the files are gone';
  foreach st in array array['removed', 'rejected', 'pending_review'] loop
    update public.advertisements set status = st::public.ad_status, files_purged_at = null where id = v;
    assert jsonb_typeof(public.get_submission_status(v, 'secret-token-secret-token')->'ad') = 'null', st || ' ad is not returned';
  end loop;
  begin
    perform public.get_submission_status(v, 'wrong-token-wrong-token-1');
    raise exception 'wrong token was accepted';
  exception when no_data_found or sqlstate 'P0002' then null;
  end;
  raise notice 'OWN AD TEST PASSED';
end $$;
rollback;
