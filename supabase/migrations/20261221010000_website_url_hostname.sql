-- Reject website URLs with empty hostname labels (e.g. "https://www..example.com").
-- NOT VALID: enforced for new and updated rows without failing on existing ones.
alter table public.advertisements
  drop constraint if exists advertisements_website_url_no_empty_label;
alter table public.advertisements
  add constraint advertisements_website_url_no_empty_label
  check (website_url is null or website_url !~* '^https?://(\.|[^/?#]*(\.\.|\.(/|\?|#|$)))') not valid;
