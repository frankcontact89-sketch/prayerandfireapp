-- Retain table RLS and return only one row per group that the caller belongs to.
create index if not exists community_inbox_live_message_latest
  on public.community_messages (group_id, created_at desc, id desc)
  where deleted_at is null;

create function public.community_group_inbox_summaries()
returns table(group_id uuid, last_created_at timestamptz, last_body text,
              last_media_type text, last_sender_id uuid, last_sender_name text,
              unread_count bigint, member_count bigint)
language sql stable security invoker set search_path = ''
as $$
select mine.group_id, recent.created_at, recent.body, recent.media_type::text, recent.sender_id, profile.username,
       (select count(*) from public.community_messages as unread
         where unread.group_id = mine.group_id and unread.deleted_at is null
           and unread.sender_id <> auth.uid()
           and not exists (
             select 1 from public.community_message_reads receipt
             where receipt.message_id = unread.id and receipt.user_id = auth.uid()
           )),
       (select count(*) from public.community_group_members gm where gm.group_id = mine.group_id)
from public.community_group_members as mine
left join lateral (
  select m.created_at, m.body, m.media_type, m.sender_id
  from public.community_messages m where m.group_id = mine.group_id and m.deleted_at is null
  order by m.created_at desc, m.id desc limit 1
) as recent on true
left join public.profiles profile on profile.id = recent.sender_id
where mine.user_id = auth.uid();
$$;
revoke all on function public.community_group_inbox_summaries() from public, anon;
grant execute on function public.community_group_inbox_summaries() to authenticated;
