-- Service-only, one claim per committed DM. No raw text in the notification.
create table public.community_direct_push_claims (
  message_id uuid primary key references public.community_direct_messages(id) on delete cascade
);
alter table public.community_direct_push_claims enable row level security;
revoke all on public.community_direct_push_claims from public, anon, authenticated;

create function public.claim_community_direct_push(_message uuid, _actor uuid)
returns table(recipient_id uuid)
language sql security definer set search_path = ''
as $$
  with target as (
    select m.id, m.recipient_id
    from public.community_direct_messages m
    where m.id = _message and m.sender_id = _actor
      and m.read_at is null
      and m.created_at >= now() - interval '10 minutes'
      and not exists (
        select 1 from public.community_blocks b
        where (b.blocker_id = m.sender_id and b.blocked_id = m.recipient_id)
           or (b.blocker_id = m.recipient_id and b.blocked_id = m.sender_id)
      )
  ), claimed as (
    insert into public.community_direct_push_claims(message_id)
    select id from target
    on conflict do nothing returning message_id
  )
  select target.recipient_id from target inner join claimed on target.id = claimed.message_id;
$$;
revoke all on function public.claim_community_direct_push(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_community_direct_push(uuid, uuid) to service_role;
