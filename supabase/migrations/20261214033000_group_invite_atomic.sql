-- Validate and consume a link in one transaction, without allowing simultaneous
-- acceptances to bypass expiry/revocation/use limits or count the same user twice.
create or replace function public.join_group_by_invite_token(_token text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  entry public.community_group_invite_links%rowtype;
  group_name text;
  inserted_rows integer;
begin
  if uid is null then return jsonb_build_object('status','unauthenticated'); end if;
  if not coalesce(public.has_community_access(uid), false) then return jsonb_build_object('status','not_approved'); end if;
  if _token is null or _token !~ '^[0-9a-f]{40}$' then return jsonb_build_object('status','invalid'); end if;

  select * into entry from public.community_group_invite_links l
  where l.token = _token and not l.revoked and l.expires_at > now()
  for update;
  if not found then return jsonb_build_object('status','invalid'); end if;
  select g.name into group_name from public.community_groups g where g.id=entry.group_id;
  if not found then return jsonb_build_object('status','invalid'); end if;

  if exists(select 1 from public.community_group_members m where m.group_id=entry.group_id and m.user_id=uid) then
    return jsonb_build_object('status','already_member','group_id',entry.group_id,'name',group_name);
  end if;
  if entry.max_uses is not null and entry.uses >= entry.max_uses then
    return jsonb_build_object('status','invalid');
  end if;

  insert into public.community_group_members(group_id,user_id,role) values(entry.group_id,uid,'member')
  on conflict do nothing;
  get diagnostics inserted_rows = row_count;
  if inserted_rows = 0 then
    return jsonb_build_object('status','already_member','group_id',entry.group_id,'name',group_name);
  end if;
  update public.community_group_invite_links set uses=uses+1,updated_at=now() where id=entry.id;
  return jsonb_build_object('status','joined','group_id',entry.group_id,'name',group_name);
end;
$$;
revoke all on function public.join_group_by_invite_token(text) from public, anon;
grant execute on function public.join_group_by_invite_token(text) to authenticated;
