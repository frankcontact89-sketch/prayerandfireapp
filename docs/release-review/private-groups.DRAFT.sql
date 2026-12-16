-- REVIEW ONLY: never run on production without authorization and isolated rehearsal.
-- Existing members and content are preserved; no row changes.
begin;
drop policy if exists "authenticated users can discover community groups" on public.community_groups;
drop policy if exists "authenticated users can join community groups" on public.community_group_members;

-- Restrictive AND gates also fence any unrelated permissive policy (including QA predicates).
create policy "private community group row gate" on public.community_groups
as restrictive for select to authenticated using (
  public.is_community_member(id, (select auth.uid())) or
  public.is_community_global_admin((select auth.uid()))
);
create policy "private community roster gate" on public.community_group_members
as restrictive for select to authenticated using (
  public.is_community_member(group_id, (select auth.uid())) or
  public.is_community_global_admin((select auth.uid()))
);
create policy "only global admins add community members directly" on public.community_group_members
as restrictive for insert to authenticated with check (
  public.is_community_global_admin((select auth.uid())) and public.has_community_access(user_id)
);

-- Existing targeted invitation RPCs remain; generic bearer invites are intentionally disabled.
-- Keep records and remove execution for ordinary clients; do not substitute a shared-URL workflow.
revoke execute on function public.create_group_invite_link(uuid) from public, anon, authenticated;
revoke execute on function public.join_group_by_invite_token(text) from public, anon, authenticated;
revoke all on public.community_group_invite_links from public, anon, authenticated;

-- DELETE removal is allowed for authorized group managers even without a global role.
-- A user can still leave their own group. Existing UPDATE trigger continues to prevent
-- modifying another membership or elevating one's own role via preference updates.
create policy "group managers remove non-owner members" on public.community_group_members
for delete to authenticated using (
  role not in ('owner','admin') and public.is_group_admin(group_id, (select auth.uid()))
);

-- Restrictive room guard duplicates the authorization boundary, preserving the separate general
-- room and existing pair/removal guards. Active sockets may need token refresh/reconnect.
create policy "private group room receive gate" on realtime.messages as restrictive
for select to authenticated using (
  realtime.topic() not like 'voice-room:%' or realtime.topic() = 'voice-room:community-general'
  or exists (select 1 from public.community_group_members as roster
    where roster.group_id::text = substring(realtime.topic() from 12)
      and roster.user_id = (select auth.uid()))
);
create policy "private group room send gate" on realtime.messages as restrictive
for insert to authenticated with check (
  realtime.topic() not like 'voice-room:%' or realtime.topic() = 'voice-room:community-general'
  or exists (select 1 from public.community_group_members as roster
    where roster.group_id::text = substring(realtime.topic() from 12)
      and roster.user_id = (select auth.uid()))
);
-- The avatar reference must not be writable to another account's upload.
-- Existing references/paths are untouched. Trusted service actions with no auth.uid()
-- must be reviewed explicitly if importing new custom references.
create function public.validate_community_avatar_object_reference()
returns trigger language plpgsql set search_path = '' as $$
begin
  if TG_OP = 'UPDATE' then
    if new.avatar_url is not distinct from old.avatar_url then return new; end if;
  end if;
  if new.avatar_url is null or new.avatar_url = '' then return new; end if;
  if (storage.foldername(new.avatar_url))[1] is distinct from auth.uid()::text
    or (storage.foldername(new.avatar_url))[2] is distinct from 'groups'
    or array_length(storage.foldername(new.avatar_url), 1) is distinct from 2 then
    raise exception 'Group avatar must reference the current administrator upload' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger guard_community_avatar_object_reference before insert or update of avatar_url
on public.community_groups for each row execute function public.validate_community_avatar_object_reference();

-- Private bucket already confirmed. A restrictive gate fences legacy permissive rules.
-- Match exact DB references, not guessed paths or globally readable avatar prefixes.
-- This draft leaves unreferenced files and historical DM media unreadable to app users
-- (nothing is deleted). Rehearse uploader error cleanup and revoked/soft-deleted attachments.
drop policy if exists "community media read" on storage.objects;
create policy "member or group manager reads linked community media"
on storage.objects for select to authenticated using (
  bucket_id = 'community-media' and (
    exists (select 1 from public.community_messages m
      where m.media_url = storage.objects.name and m.deleted_at is null
        and (storage.foldername(storage.objects.name))[2] = m.group_id::text
        and public.is_community_member(m.group_id, (select auth.uid())))
    or exists (select 1 from public.community_groups g
      where g.avatar_url = storage.objects.name
        and (public.is_community_member(g.id, (select auth.uid()))
          or public.is_community_global_admin((select auth.uid()))))
  )
);
create policy "only linked accessible community media"
on storage.objects as restrictive for select to authenticated using (
  bucket_id <> 'community-media' or (
    exists (select 1 from public.community_messages m
      where m.media_url = storage.objects.name and m.deleted_at is null
        and (storage.foldername(storage.objects.name))[2] = m.group_id::text
        and public.is_community_member(m.group_id, (select auth.uid())))
    or exists (select 1 from public.community_groups g
      where g.avatar_url = storage.objects.name
        and (public.is_community_member(g.id, (select auth.uid()))
          or public.is_community_global_admin((select auth.uid()))))
  )
);
-- Already-signed links live until expiration. Do not change signing keys or storage records.
commit;
