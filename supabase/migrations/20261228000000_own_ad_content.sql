-- Submitters can make a share video of their own ad, also after it was replaced.
-- Only published content is returned (it was public already), only to the holder
-- of the private token, and only while the files still exist.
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
    -- what was on the billboard, so its owner can make a video or picture of it
    'ad', case when a.status in ('published', 'superseded') and a.files_purged_at is null and a.media_url is not null
               then public.ad_public_json(a) else null end,
    'payment', case when p.id is null then null else jsonb_build_object(
      'status', p.payment_status, 'provider', p.provider, 'transaction_id', p.transaction_id,
      'created_at', p.created_at, 'verified_at', p.verified_at) end
  );
end $$;
