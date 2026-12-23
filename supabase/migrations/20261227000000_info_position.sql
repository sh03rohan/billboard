-- When a video ad shows its title / description / CTA: after the video
-- (default, the original behaviour) or before it, as soon as the ad loads.
alter table public.advertisements
  add column if not exists info_position text not null default 'after'
  check (info_position in ('after', 'before'));

create or replace function public.ad_public_json(a public.advertisements) returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'id', a.id,
    'title', a.title,
    'description', a.description,
    'media_type', a.media_type,
    'media_url', a.media_url,
    'poster_url', a.poster_url,
    'custom_fields', a.custom_fields,
    'cta_text', a.cta_text,
    'website_url', a.website_url,
    'contact_info', a.contact_info,
    'info_display_seconds', a.info_display_seconds,
    'info_position', a.info_position,
    'published_at', a.published_at
  );
$$;

grant select (info_position) on public.advertisements to anon, authenticated;
