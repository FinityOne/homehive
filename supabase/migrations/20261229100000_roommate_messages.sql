-- Messaging between two students who have accepted each other.
--
-- `roommate_connections.message` already holds one piece of writing: the line
-- the sender attached to their request. That is a knock on a door, not a
-- conversation — it is written once, it cannot be replied to, and the only
-- thing the recipient can do with it is accept or decline. Students who accept
-- each other currently leave the product entirely and finish the conversation
-- over the email addresses the acceptance released.
--
-- This table is the conversation. One row per message, both directions, on a
-- connection that both students have already agreed to.
--
-- ── WHEN A THREAD EXISTS ─────────────────────────────────────────────────────
-- Only on an **accepted** connection, and the API enforces it on every read and
-- every write rather than trusting the UI. That is the same line the rest of
-- this feature draws, for the same reason: a pending request is one student's
-- interest, and letting it carry a reply channel would hand anybody an
-- unsolicited inbox into a 19-year-old's evening. The request's own `message`
-- is rendered as the first bubble of the thread once it opens, so nothing the
-- sender wrote is lost — but it stays the only thing either side can say until
-- the recipient says yes.
--
-- This is also why the table has no `from_profile_id`/`to_profile_id` pair of
-- its own: a message belongs to a connection, and the connection is the thing
-- that carries the consent. A message that could name its own recipient would
-- be a second way to reach somebody, next to the one that is checked.

create table if not exists public.roommate_messages (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),

  -- Cascade: deleting the connection deletes the conversation. A declined or
  -- withdrawn connection should not leave readable messages behind it.
  connection_id uuid not null references public.roommate_connections(id) on delete cascade,

  -- Who wrote it. Checked against the connection's two sides by the API — the
  -- FK alone would admit a third student's id.
  sender_profile_id uuid not null references public.roommate_profiles(id) on delete cascade,

  body text not null,

  -- Set when the *other* side loads the thread. Drives the unread count on the
  -- portal's Messages tab and nothing else; it is not a read receipt shown to
  -- the sender, because this audience did not ask for one.
  read_at timestamptz,

  constraint roommate_messages_body_len
    check (char_length(btrim(body)) between 1 and 2000)
);

-- The thread read: every message on one connection, oldest first.
create index if not exists roommate_messages_thread_idx
  on public.roommate_messages (connection_id, created_at);

-- The unread count: somebody else's messages on my connections that I have not
-- opened. Partial, because a read message is never the subject of this query.
create index if not exists roommate_messages_unread_idx
  on public.roommate_messages (sender_profile_id, connection_id)
  where read_at is null;

-- ── RLS ──────────────────────────────────────────────────────────────────────
-- Either side of the connection may read the thread. Note there is no INSERT or
-- UPDATE policy: every write goes through /api/roommates/messages under the
-- service role, which is the only thing that checks the connection is accepted
-- and that the sender is actually on it. A client-side insert policy would
-- have to re-derive both of those in SQL, in a second place, and a client that
-- can write its own `sender_profile_id` can write somebody else's.
alter table public.roommate_messages enable row level security;

drop policy if exists "Both sides read their messages" on public.roommate_messages;
create policy "Both sides read their messages"
  on public.roommate_messages for select to authenticated
  using (
    private.is_admin()
    or exists (
      select 1
        from public.roommate_connections c
        join public.roommate_profiles p
          on p.id in (c.from_profile_id, c.to_profile_id)
       where c.id = connection_id
         and p.user_id = auth.uid()
    )
  );

-- ── GRANTS ───────────────────────────────────────────────────────────────────
-- Supabase stopped auto-granting on 30 Oct 2026; an ungranted table answers
-- `permission denied` however permissive its RLS. Deliberately narrower than
-- `grant all`: authenticated reads, the server writes. `npm run verify:grants`
-- reports the narrowing and fails only on no grant at all.
grant select on public.roommate_messages to authenticated;
grant all on public.roommate_messages to service_role;
