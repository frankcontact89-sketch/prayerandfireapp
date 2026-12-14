-- Synthetic CI schema: never apply to a linked/hosted database.
create table public.profiles (id uuid primary key references auth.users(id), username text);
create table public.community_groups (id uuid primary key default gen_random_uuid(), name text not null);
create table public.community_group_members (group_id uuid references public.community_groups(id), user_id uuid references auth.users(id), role text, primary key(group_id,user_id));
create table public.community_messages (id uuid primary key default gen_random_uuid(), group_id uuid references public.community_groups(id), sender_id uuid references auth.users(id), body text, media_type text, created_at timestamptz default now(), deleted_at timestamptz);
create table public.community_message_reads (message_id uuid references public.community_messages(id), user_id uuid references auth.users(id), primary key(message_id,user_id));
create table public.community_blocks (blocker_id uuid references auth.users(id), blocked_id uuid references auth.users(id), primary key(blocker_id,blocked_id));
create table public.community_group_invite_links (
  id uuid primary key default gen_random_uuid(), group_id uuid references public.community_groups(id),
  token text unique not null, revoked boolean default false, expires_at timestamptz not null,
  max_uses int, uses int not null default 0, updated_at timestamptz default now()
);
alter table public.profiles enable row level security;
alter table public.community_groups enable row level security;
alter table public.community_group_members enable row level security;
alter table public.community_messages enable row level security;
alter table public.community_message_reads enable row level security;
alter table public.community_blocks enable row level security;
alter table public.community_group_invite_links enable row level security;
grant select on public.profiles, public.community_group_members, public.community_messages, public.community_message_reads to authenticated;
grant all on public.profiles,public.community_groups,public.community_group_members,public.community_messages,public.community_message_reads,public.community_blocks,public.community_group_invite_links to service_role;
create policy "fixture profile directory" on public.profiles for select to authenticated using (true);
create function public.fixture_group_member(g uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from public.community_group_members m where m.group_id=g and m.user_id=auth.uid());
$$;
revoke all on function public.fixture_group_member(uuid) from public,anon;
grant execute on function public.fixture_group_member(uuid) to authenticated;
create policy "fixture membership visibility" on public.community_group_members for select to authenticated using (public.fixture_group_member(group_id));
create policy "fixture group messages visibility" on public.community_messages for select to authenticated using (public.fixture_group_member(group_id));
create policy "fixture own receipts" on public.community_message_reads for select to authenticated using (user_id=auth.uid());
create function public.is_community_approved(uid uuid) returns boolean language sql stable security definer set search_path='' as $$
  select uid is not null and exists(select from public.profiles p where p.id=uid);
$$;
revoke all on function public.is_community_approved(uuid) from public,anon,authenticated;
