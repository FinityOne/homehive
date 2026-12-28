-- Turning the roommate form into a roommate *profile*.
--
-- `/roommates` has until now been a four-step lead form: a student answered
-- eighteen questions, the row landed in `roommate_profiles`, and the screen
-- promised "we'll reach out within 24 hours". Nothing was owned by the student
-- — no account, no way back in, no way to change an answer, and above all no
-- way to see the other students who answered the same questions. The matching
-- was a human promise, done by hand, out of band.
--
-- Three things change here, and they are the three the product needed:
--
--   1. **A profile belongs to an account.** `user_id` ties the row to
--      `auth.users`, so the student can come back to the tenant portal and
--      edit it. Until a row is claimed `user_id` is null and the row still
--      works exactly as it did — the five existing rows keep working, and a
--      student who starts the form logged out is not turned away at question
--      one. `email` is the claim key, which is why it is unique now.
--
--   2. **A face.** `photo_url` is the single biggest thing standing between a
--      list of attribute rows and a person someone will actually message. It
--      is strongly advised in the flow and never required: a student without a
--      photo is matched exactly the same, they just convert worse, and
--      `profileStrength()` in src/lib/roommateMatch.ts is where we say so.
--
--   3. **Reaching each other.** `roommate_connections` is a request from one
--      profile to another. Contact details are released on `accepted` and at
--      no other moment — which is the only reason it is safe to show students
--      to each other at all.
--
-- ── AND ONE BUG ──────────────────────────────────────────────────────────────
-- The table shipped with RLS on and a SELECT policy reading `using (true)` for
-- role PUBLIC. It is named "Service role reads all", but service_role bypasses
-- RLS and never needed a policy; what that policy actually did was let *anon*
-- read every row in the table — eighteen personal answers, an email address and
-- a phone number per student, over the public Data API. It is replaced below
-- with owner-and-admin, before a photograph of each student's face is added to
-- the same row. Every student-facing read of somebody *else's* profile goes
-- through the service role in /api/roommates/matches, which chooses the fields.

-- ── PROFILE COLUMNS ──────────────────────────────────────────────────────────
alter table public.roommate_profiles
  -- Null until claimed. `on delete set null` rather than cascade: deleting an
  -- account should not silently delete a profile other students may already
  -- have accepted a connection with — it orphans it, and the orphan is then
  -- hidden by the `status` filter rather than vanishing mid-conversation.
  add column if not exists user_id uuid references auth.users(id) on delete set null,

  -- The public object URL in the `roommate-photos` bucket (created below).
  add column if not exists photo_url text,
  add column if not exists photo_updated_at timestamptz,

  -- One line in the student's own words, shown above the attributes. Capped
  -- short on purpose: `about_me` is the paragraph, this is the thing you read
  -- first. The cap is enforced here as well as in the UI because the UI is not
  -- the only writer.
  add column if not exists headline text,

  -- Free-ish tags the student picks, used as a tie-break and as conversation
  -- openers ("you both put Gym and Cooking"). Never scored as a hard filter:
  -- nobody fails to be a good roommate for not liking hiking.
  add column if not exists interests text[] not null default '{}',

  -- The student's own gender, and the reason it is here: the form has always
  -- asked "gender preference for housemates" and has never had anything to
  -- check that preference against. A student who answered "Women only" was
  -- answering into the void. It is optional and it is the one field whose
  -- absence is handled generously — see `genderPreferenceAllows` in
  -- src/lib/roommateMatch.ts, which admits an unstated gender rather than
  -- filtering it out, because emptying a student's board is not honouring
  -- their preference either.
  add column if not exists gender text,

  -- Which ASU campus they actually attend. Tempe is most of the market, but a
  -- Polytechnic student matched to a Tempe house has a 40-minute commute, and
  -- that is worth knowing before anybody messages anybody.
  add column if not exists campus text,

  -- 'matches'  — listed to other students who are looking (the default: a
  --              student fills this in *to be found*)
  -- 'hidden'   — keeps the profile and the matches, shows the student to
  --              nobody. The off switch has to exist and has to be one tap.
  add column if not exists visibility text not null default 'matches',

  add column if not exists updated_at timestamptz not null default now(),

  -- Touched whenever the student opens their matches. A profile nobody has
  -- looked at since last spring is still true, but it should not outrank a
  -- student who was here this morning.
  add column if not exists last_active_at timestamptz not null default now();

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'roommate_profiles_visibility_check'
  ) then
    alter table public.roommate_profiles
      add constraint roommate_profiles_visibility_check
      check (visibility in ('matches', 'hidden'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'roommate_profiles_headline_len'
  ) then
    alter table public.roommate_profiles
      add constraint roommate_profiles_headline_len
      check (headline is null or char_length(headline) <= 90);
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'roommate_profiles_gender_check'
  ) then
    alter table public.roommate_profiles
      add constraint roommate_profiles_gender_check
      check (gender is null or gender in ('female', 'male', 'nonbinary', 'prefer_not_to_say'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'roommate_profiles_campus_check'
  ) then
    alter table public.roommate_profiles
      add constraint roommate_profiles_campus_check
      check (campus is null or campus in ('Tempe', 'Downtown Phoenix', 'Polytechnic', 'West Valley', 'Online / hybrid'));
  end if;
end $$;

-- One profile per account, and one LIVE profile per email address — the email
-- is how a row written logged-out is claimed by the account created ten seconds
-- later, so two live rows for one address would strand the older one.
--
-- The form let the same student submit twice (prod had one such pair, a day
-- apart), so the older of any duplicate is retired first. Retired rather than
-- deleted: it is a student's own answers, the newer row is the one they meant,
-- and `status` is already how this table says "not in the pool". That is also
-- why the index is partial — a retired row keeps its email, and the claim
-- lookup only ever asks for the active one.
update public.roommate_profiles p
   set status = 'superseded'
 where status = 'active'
   and exists (
     select 1 from public.roommate_profiles q
      where lower(q.email) = lower(p.email)
        and q.status = 'active'
        and (q.created_at, q.id) > (p.created_at, p.id)
   );

create unique index if not exists roommate_profiles_user_id_key
  on public.roommate_profiles (user_id) where user_id is not null;
create unique index if not exists roommate_profiles_email_key
  on public.roommate_profiles (lower(email)) where status = 'active';

-- The matcher's own query: everyone currently listed, newest activity first.
create index if not exists roommate_profiles_listed_idx
  on public.roommate_profiles (status, visibility, last_active_at desc);

create or replace function public.touch_roommate_profile()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trg_touch_roommate_profile on public.roommate_profiles;
create trigger trg_touch_roommate_profile
  before update on public.roommate_profiles
  for each row execute function public.touch_roommate_profile();

-- ── CONNECTIONS ──────────────────────────────────────────────────────────────
-- A request from one student to another. The pair is unique in one direction
-- only: if A asked B and B asks A, that second row is what we read as a mutual
-- interest, and the API accepts it rather than erroring.
create table if not exists public.roommate_connections (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  responded_at timestamptz,

  from_profile_id uuid not null references public.roommate_profiles(id) on delete cascade,
  to_profile_id   uuid not null references public.roommate_profiles(id) on delete cascade,

  -- 'pending'  — sent, not answered
  -- 'accepted' — THE ONLY state in which either side sees the other's email
  --              or phone. Everything else shows a first name and an initial.
  -- 'declined' — answered no. Kept rather than deleted so the sender cannot
  --              simply ask again, and so "declined" can mean "don't show me
  --              this person again".
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),

  -- What the sender wrote. Shown to the recipient verbatim, so it is the one
  -- field in this table a human composes, and it is capped.
  message text,

  -- Score at the time of asking, kept for the admin view of whether the
  -- matcher's idea of a good match agrees with the students'.
  score integer,

  constraint roommate_connections_not_self check (from_profile_id <> to_profile_id),
  constraint roommate_connections_message_len check (message is null or char_length(message) <= 500)
);

create unique index if not exists roommate_connections_pair_key
  on public.roommate_connections (from_profile_id, to_profile_id);
create index if not exists roommate_connections_to_idx
  on public.roommate_connections (to_profile_id, status, created_at desc);

-- ── RLS ──────────────────────────────────────────────────────────────────────
-- Replace the accidental anon-reads-everything policy. Note what is NOT here:
-- there is no policy letting one authenticated student read another student's
-- profile row. That read exists — it is the whole feature — but it happens in
-- /api/roommates/matches under the service role, which returns a chosen subset
-- of fields. A policy cannot choose columns, so it is the wrong tool for it.
drop policy if exists "Service role reads all" on public.roommate_profiles;

drop policy if exists "Students read their own roommate profile" on public.roommate_profiles;
create policy "Students read their own roommate profile"
  on public.roommate_profiles for select to authenticated
  using (user_id = auth.uid() or private.is_admin());

-- Still open to anon inserts: the form's first question must not be "log in".
-- The server route is the only thing that ever writes `user_id`.
drop policy if exists "Anyone can insert" on public.roommate_profiles;
create policy "Anyone can start a roommate profile"
  on public.roommate_profiles for insert
  with check (user_id is null or user_id = auth.uid());

drop policy if exists "Students update their own roommate profile" on public.roommate_profiles;
create policy "Students update their own roommate profile"
  on public.roommate_profiles for update to authenticated
  using (user_id = auth.uid() or private.is_admin())
  with check (user_id = auth.uid() or private.is_admin());

alter table public.roommate_connections enable row level security;

-- Either side of a connection may read it. `private.is_admin()` is a definer
-- function, so this does not recurse into profiles' own policies.
drop policy if exists "Both sides read their connections" on public.roommate_connections;
create policy "Both sides read their connections"
  on public.roommate_connections for select to authenticated
  using (
    private.is_admin()
    or exists (
      select 1 from public.roommate_profiles p
      where p.user_id = auth.uid()
        and p.id in (from_profile_id, to_profile_id)
    )
  );

-- ── GRANTS ───────────────────────────────────────────────────────────────────
-- Supabase stopped auto-granting on 30 Oct 2026; an ungranted table answers
-- `permission denied` however permissive its RLS. `roommate_connections` is
-- written only by the server under the service role, so authenticated gets
-- select alone — deliberately narrower, which `npm run verify:grants` reports
-- and does not fail on.
grant select on public.roommate_connections to authenticated;
grant all on public.roommate_connections to service_role;

-- ── PHOTOS ───────────────────────────────────────────────────────────────────
-- HEIC and HEIF are in the list because half of this audience is uploading
-- straight from an iPhone, where `File.type` is routinely empty and the
-- extension is the only honest signal. `resolveUpload` in src/lib/photoUpload.ts
-- is what turns that extension into the content type this bucket checks.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'roommate-photos', 'roommate-photos', true, 10485760,
  array['image/jpeg','image/jpg','image/png','image/webp','image/heic','image/heif','image/avif']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- First path segment is the uploader's uid. See `roommatePhotoPath` in
-- src/lib/roommateProfile.ts — change one and the other stops working.
drop policy if exists "Roommate photos are publicly readable" on storage.objects;
create policy "Roommate photos are publicly readable"
  on storage.objects for select
  using (bucket_id = 'roommate-photos');

drop policy if exists "Students upload their own roommate photo" on storage.objects;
create policy "Students upload their own roommate photo"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'roommate-photos'
    and (storage.foldername(name))[1] = (auth.uid())::text
  );

drop policy if exists "Students replace their own roommate photo" on storage.objects;
create policy "Students replace their own roommate photo"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'roommate-photos'
    and (storage.foldername(name))[1] = (auth.uid())::text
  );

drop policy if exists "Students delete their own roommate photo" on storage.objects;
create policy "Students delete their own roommate photo"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'roommate-photos'
    and (storage.foldername(name))[1] = (auth.uid())::text
  );
