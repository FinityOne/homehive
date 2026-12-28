-- Where a real student quote goes when we finally have one.
--
-- The home page now carries a voices section. Until this table has rows it
-- draws the house-voice set in `src/lib/testimonials.ts`, which is invented
-- copy and is labelled as such on the page. That label is the whole reason this
-- table exists: illustrative copy is defensible only while it is *marked*, and
-- the honest end state is that it gets replaced rather than relabelled. An
-- approved row here supersedes the whole illustrative set — see
-- `resolveHomeVoices()`.
--
-- Three things are modelled deliberately:
--
--   1. **Consent is a column, not a convention.** A testimonial is a person's
--      words published under their name. `consent_source` records where they
--      agreed (an email thread, a reply, a signed form) and `consented_at`
--      when. A row with neither cannot be approved — the check below enforces
--      it, because "I'm sure they said it was fine" is exactly the thing that
--      gets a marketplace a letter.
--   2. **`status` gates the public read, not a boolean.** `pending` is the
--      landing state for anything collected; `approved` is public; `hidden`
--      retires a quote without deleting the record of it, which matters if the
--      person later withdraws and we need to show when we stopped using it.
--   3. **No figures in a quote.** Enforced in the verify script rather than
--      here (a regex in a check constraint is a bad place to argue about
--      punctuation), but the rule is the same one `weeklyContent.ts` has
--      always had: a number in quotation marks is a testimonial pretending to
--      be data.
--
-- Deliberately NOT modelled: a rating. HomeHive does not collect star ratings,
-- and a column for one invites a star row on the home page that nothing counts.

create table if not exists public.testimonials (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  -- Who said it. `author_name` is published as given — "Maya R." is the shape
  -- we ask for, and shortening is the author's call, not ours.
  author_name   text not null,
  -- "Biomedical Sciences ’28" for a student, "Owner, 2 houses in Tempe" for a
  -- landlord. Free text: a degree programme does not fit an enum.
  author_detail text,
  -- Where they live, in their own words: "Apache Blvd, near the light rail".
  author_area   text,
  -- 'student' or 'landlord'. The home page shows students; the landlord page
  -- is free to read the other side out of the same table.
  audience      text not null default 'student'
                check (audience in ('student', 'landlord')),

  quote         text not null check (length(btrim(quote)) between 40 and 400),

  -- Optional: the listing or account the quote came from, so a quote can be
  -- traced back to the tenancy it describes.
  property_slug text,

  status        text not null default 'pending'
                check (status in ('pending', 'approved', 'hidden')),

  -- How we know they agreed to be quoted publicly, and when.
  consent_source text,
  consented_at   timestamptz,

  -- Lowest first on the page. Ties fall back to `created_at`.
  sort_order    int not null default 100,

  -- An approved quote must carry its consent. Nothing else is gated: a pending
  -- row is a note-to-self and may be incomplete.
  constraint testimonials_approved_needs_consent check (
    status <> 'approved'
    or (consent_source is not null and consented_at is not null)
  )
);

comment on table public.testimonials is
  'Real, consented testimonials. The public home page reads only status = '
  '''approved'' rows; with none, it draws the labelled illustrative set in '
  'src/lib/testimonials.ts. An approved row replaces that set entirely.';

comment on column public.testimonials.consent_source is
  'Where the author agreed to be quoted publicly — an email thread, a reply, a '
  'form. Required before a row may be approved (testimonials_approved_needs_consent).';

-- The public read: approved rows for one audience, in display order.
create index if not exists testimonials_public_idx
  on public.testimonials (audience, sort_order, created_at desc)
  where status = 'approved';

create or replace function public.touch_testimonials_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists testimonials_touch on public.testimonials;
create trigger testimonials_touch
  before update on public.testimonials
  for each row execute function public.touch_testimonials_updated_at();

-- ─── RLS ─────────────────────────────────────────────────────────────────────
alter table public.testimonials enable row level security;

-- Anyone may read an approved quote. That is the point of approving it.
drop policy if exists "Approved testimonials are public" on public.testimonials;
create policy "Approved testimonials are public"
  on public.testimonials for select
  to anon, authenticated
  using (status = 'approved');

-- Admins see and manage every row, including the pending ones.
drop policy if exists "Admins manage testimonials" on public.testimonials;
create policy "Admins manage testimonials"
  on public.testimonials for all
  to authenticated
  using (private.is_admin())
  with check (private.is_admin());

drop policy if exists "Service role manages testimonials" on public.testimonials;
create policy "Service role manages testimonials"
  on public.testimonials for all
  to service_role
  using (true) with check (true);

-- ─── GRANTS ──────────────────────────────────────────────────────────────────
-- Supabase stopped auto-granting on table creation (30 Oct 2026): without
-- these, every read above answers `permission denied` however permissive the
-- policies are. Narrowed on purpose — the public needs SELECT and nothing
-- more, and `npm run verify:grants` reports the narrowing rather than failing
-- it. A later GRANT cannot take away what an earlier one gave, so the revoke
-- and the grant are in this one file.
revoke all on public.testimonials from anon;
grant select on public.testimonials to anon;

revoke all on public.testimonials from authenticated;
grant select, insert, update, delete on public.testimonials to authenticated;

grant all on public.testimonials to service_role;
