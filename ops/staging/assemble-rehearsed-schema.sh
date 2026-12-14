#!/usr/bin/env bash
# Assemble the exact rehearsed app schema, without any production dump.
set -euo pipefail
umask 077
source_dir="${1:?Pass the repository migration directory}"
dest="${2:?Pass a new private SQL file}"
test -d "$source_dir"
test ! -e "$dest"
shopt -s nullglob
migrations=("$source_dir"/*.sql)
(( ${#migrations[@]} > 35 ))
parts=0
for src in "${migrations[@]}"; do
  case "${src##*/}" in
    20260813011000_prayer_fire_community.sql|20260813030000_community_chat.sql|20260813031500_community_messaging.sql|20261028130000_admin_branding.sql)
      continue ;;
    20261125210000_community_conversations.sql)
      cat <<'SQL'
-- Isolated equivalent using the canonical legacy role checks only. No new roles or users.
create function public.is_community_global_admin(target_user uuid)
returns boolean language sql stable security definer set search_path = ''
as $contract$ select coalesce(target_user = auth.uid() and public.is_community_staff(target_user), false) $contract$;
create function public.has_community_access(target_user uuid)
returns boolean language sql stable security definer set search_path = ''
as $contract$ select coalesce(target_user = auth.uid() and public.is_community_approved(target_user), false) $contract$;
revoke all on function public.is_community_global_admin(uuid), public.has_community_access(uuid) from public, anon;
grant execute on function public.is_community_global_admin(uuid), public.has_community_access(uuid) to authenticated;
SQL
      ;;
  esac
  printf '\n-- BEGIN %s\n' "${src##*/}"
  case "${src##*/}" in
    20261125212000_community_membership_updates.sql)
      # Realtime already includes this table from August; keep the function.
      sed '/^alter publication supabase_realtime add table public\.community_group_members;$/d' "$src" ;;
    *) cat "$src" ;;
  esac
  printf '\n-- END %s\n' "${src##*/}"
  ((++parts))
done > "$dest"
(( parts > 35 ))
printf 'Assembled %s repository migrations for isolated testing only.\n' "$parts"
