alter table public.prayer_room_participant_controls
  add column mic_muted_until timestamptz,
  add column voice_request_at timestamptz,
  add column voice_granted_at timestamptz;

create table public.prayer_room_voice_policy (
  room text primary key,
  mute_all_at timestamptz not null,
  mute_all_by uuid not null references auth.users on delete cascade
);
alter table public.prayer_room_voice_policy enable row level security;
revoke all on public.prayer_room_voice_policy from public, anon, authenticated;

create or replace function public.prayer_room_controls(_room text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  caller uuid := auth.uid();
  is_admin boolean; is_mod boolean; allowed boolean;
  own public.prayer_room_participant_controls%rowtype;
  policy public.prayer_room_voice_policy%rowtype;
  mass boolean;
begin
  if not coalesce(public.prayer_room_member(_room, caller), false) then
    raise exception 'Prayer room access denied' using errcode='42501';
  end if;
  select * into own from public.prayer_room_participant_controls where room=_room and user_id=caller;
  select * into policy from public.prayer_room_voice_policy where room=_room;
  is_admin := public.prayer_room_admin(_room,caller);
  is_mod := is_admin or coalesce(own.moderator_until>now(),false);
  allowed := public.prayer_room_not_removed(_room);
  mass := coalesce(policy.mute_all_at>now()-interval '10 minutes',false);
  return jsonb_build_object(
    'admin',is_admin,'moderator',is_mod,
    'removed_users',coalesce((select jsonb_agg(pc.user_id) from public.prayer_room_participant_controls pc where pc.room=_room and pc.removed_until>now()),'[]'::jsonb),
    'turn_at',case when own.turn_requested_at>now()-interval '30 seconds' then own.turn_requested_at end,
    'voice_version',1,
    'mic_muted',coalesce(own.mic_muted_until>now(),false) or (mass and policy.mute_all_by<>caller and (own.voice_granted_at is null or own.voice_granted_at<policy.mute_all_at)),
    'voice_requested',coalesce(own.voice_request_at>now()-interval '2 minutes',false),
    'voice_requests',case when is_mod and allowed then coalesce((
      select jsonb_agg(pc.user_id order by pc.voice_request_at) from public.prayer_room_participant_controls pc
      where pc.room=_room and pc.voice_request_at>now()-interval '2 minutes'
        and (pc.removed_until is null or pc.removed_until<=now()) and public.prayer_room_member(_room,pc.user_id)
    ),'[]'::jsonb) else '[]'::jsonb end,
    'mute_all_active',allowed and mass,
    'mute_all_exempt_users',case when allowed and mass then
      (case when public.prayer_room_member(_room,policy.mute_all_by) then jsonb_build_array(policy.mute_all_by) else '[]'::jsonb end)
      || coalesce((select jsonb_agg(pc.user_id) from public.prayer_room_participant_controls pc where pc.room=_room
          and pc.voice_granted_at>=policy.mute_all_at and public.prayer_room_member(_room,pc.user_id)),'[]'::jsonb)
      else '[]'::jsonb end,
    'mic_muted_users',case when allowed then coalesce((
      select jsonb_agg(pc.user_id) from public.prayer_room_participant_controls pc where pc.room=_room
        and pc.mic_muted_until>now() and public.prayer_room_member(_room,pc.user_id)
    ),'[]'::jsonb) else '[]'::jsonb end
  );
end;
$$;

create function public.prayer_room_voice_action(_room text,_target uuid,_action text) returns void
language plpgsql volatile security definer set search_path='' as $$
declare caller uuid := auth.uid(); is_admin boolean; moment timestamptz;
begin
  if not coalesce(public.prayer_room_member(_room,caller),false) or not public.prayer_room_not_removed(_room)
      or _action is null or _action not in ('request','cancel','mute','mute_all','grant','deny') then
    raise exception 'Prayer room voice action denied' using errcode='42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('prayer-room-voice:'||_room,0));
  moment := clock_timestamp();
  if _action in ('request','cancel') then
    if _target is not null then raise exception 'Use only your own request' using errcode='42501'; end if;
    if _action='cancel' then
      update public.prayer_room_participant_controls set voice_request_at=null where room=_room and user_id=caller;
    else
      insert into public.prayer_room_participant_controls(room,user_id,voice_request_at) values(_room,caller,moment)
      on conflict(room,user_id) do update set voice_request_at=excluded.voice_request_at
        where prayer_room_participant_controls.voice_request_at is null or prayer_room_participant_controls.voice_request_at<=moment-interval '2 minutes';
    end if;
    return;
  end if;
  is_admin := public.prayer_room_admin(_room,caller);
  if not is_admin and not exists (select 1 from public.prayer_room_participant_controls pc where pc.room=_room and pc.user_id=caller and pc.moderator_until>now()) then
    raise exception 'Prayer room moderation required' using errcode='42501';
  end if;
  if _action='mute_all' then
    if _target is not null then raise exception 'Mute all accepts no target' using errcode='42501'; end if;
    insert into public.prayer_room_voice_policy (room,mute_all_at,mute_all_by) values (_room,moment,caller)
    on conflict (room) do update set mute_all_at=excluded.mute_all_at,mute_all_by=excluded.mute_all_by;
    return;
  end if;
  if _target is null or _target=caller or not coalesce(public.prayer_room_member(_room,_target),false)
     or exists (select 1 from public.prayer_room_participant_controls pc where pc.room=_room and pc.user_id=_target and pc.removed_until>now()) then
    raise exception 'Invalid prayer room target' using errcode='42501';
  end if;
  if _action in ('mute','grant') and not is_admin and (public.prayer_room_admin(_room,_target) or exists (
    select 1 from public.prayer_room_participant_controls pc where pc.room=_room and pc.user_id=_target and pc.moderator_until>now()
  )) then
    raise exception 'A moderator cannot override the microphone policy of a higher or peer role' using errcode='42501';
  end if;
  if _action='mute' then
    insert into public.prayer_room_participant_controls(room,user_id,mic_muted_until) values(_room,_target,moment+interval '10 minutes')
    on conflict(room,user_id) do update set mic_muted_until=excluded.mic_muted_until,voice_granted_at=null;
  else
    update public.prayer_room_participant_controls
      set voice_request_at=null,
          mic_muted_until=case when _action='grant' then null else mic_muted_until end,
          voice_granted_at=case when _action='grant' then moment else voice_granted_at end,
          turn_requested_at=case when _action='grant' then moment else turn_requested_at end
      where room=_room and user_id=_target and voice_request_at>moment-interval '2 minutes';
    if not found then raise exception 'No pending request' using errcode='42501'; end if;
  end if;
end;
$$;
revoke all on function public.prayer_room_voice_action(text,uuid,text) from public,anon;
grant execute on function public.prayer_room_voice_action(text,uuid,text) to authenticated;
