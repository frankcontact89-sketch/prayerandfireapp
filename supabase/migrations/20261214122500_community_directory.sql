create table public.community_directory_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 60),
  allow_dm boolean not null default false
);
alter table public.community_directory_preferences enable row level security;
revoke all on public.community_directory_preferences from public, anon, authenticated;

-- Empty name removes the listing. No existing profile name is automatically reused.
create function public.community_directory_set(_name text, _dm boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  name text := btrim(coalesce(_name, ''));
begin
  if uid is null or not coalesce(public.has_community_access(uid), false) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  if name = '' then
    delete from public.community_directory_preferences where user_id=uid;
  else
    if not exists (select 1 from public.profiles p where p.id=uid) then
      raise exception 'Access denied' using errcode='42501';
    end if;
    if char_length(name) not between 2 and 60 or name ~ '[@[:digit:][:cntrl:]]' or not name ~ '[[:alpha:]]'
       or exists (select 1 from auth.users u where u.id=uid and lower(split_part(u.email,'@',1))=lower(name))
    then raise exception 'Invalid directory name' using errcode='22023'; end if;
    insert into public.community_directory_preferences(user_id,display_name,allow_dm)
    values(uid,name,coalesce(_dm,false)) on conflict(user_id) do update
    set display_name=excluded.display_name, allow_dm=excluded.allow_dm;
  end if;
end $$;

create function public.community_directory_page(_query text, _offset integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); term text := left(lower(btrim(coalesce(_query,''))),60);
begin
  if uid is null or not coalesce(public.has_community_access(uid), false) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  return jsonb_build_object(
    'total',(select count(*) from public.community_directory_preferences d join public.profiles p on p.id=d.user_id),
    'mine',(select jsonb_build_object('name',d.display_name,'canMessage',d.allow_dm)
      from public.community_directory_preferences d where d.user_id=uid),
    'members',coalesce((select jsonb_agg(to_jsonb(item) order by lower(item.name),item.id) from (
      select d.user_id as id,d.display_name as name, public.is_community_global_admin(d.user_id) as admin,
      d.allow_dm and d.user_id<>uid and public.can_send_community_direct_message(d.user_id) as "canMessage"
      from public.community_directory_preferences d
      join public.profiles p on p.id=d.user_id
      where (term='' or strpos(lower(d.display_name),term)>0)
        and not exists(select from public.community_blocks b where
          (b.blocker_id=uid and b.blocked_id=d.user_id) or (b.blocker_id=d.user_id and b.blocked_id=uid))
      order by lower(d.display_name),d.user_id offset least(10000,greatest(0,coalesce(_offset,0))) limit 31
    ) item),'[]'::jsonb));
end $$;

create function public.community_directory_dm_allowed(_peer uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and coalesce(public.has_community_access(auth.uid()),false)
    and exists(select from public.community_directory_preferences d join public.profiles p on p.id=d.user_id where d.user_id=_peer and d.allow_dm)
    and public.can_send_community_direct_message(_peer);
$$;
revoke all on function public.community_directory_set(text,boolean), public.community_directory_page(text,integer), public.community_directory_dm_allowed(uuid) from public, anon, authenticated;
grant execute on function public.community_directory_set(text,boolean), public.community_directory_page(text,integer), public.community_directory_dm_allowed(uuid) to authenticated;
