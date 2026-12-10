create or replace function public.set_user_role(p_user_id uuid, p_role public.app_role)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  -- One role change at a time, so the last-manager check below cannot be raced.
  perform pg_advisory_xact_lock(hashtext('resq.role_changes'));
  if not public.has_role(auth.uid(), 'emergency_manager') then raise exception 'Only an emergency manager can change roles'; end if;
  if p_role <> 'emergency_manager'
     and exists (select 1 from public.user_roles where user_id = p_user_id and role = 'emergency_manager')
     and (select count(*) from public.user_roles where role = 'emergency_manager') <= 1 then
    raise exception 'The last emergency manager cannot be demoted';
  end if;
  delete from public.user_roles where user_id = p_user_id;
  insert into public.user_roles (user_id, role) values (p_user_id, p_role);
  perform public.write_audit('role.changed', 'user', p_user_id, jsonb_build_object('role', p_role));
end $function$;

create or replace function public.revoke_user_access(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  perform pg_advisory_xact_lock(hashtext('resq.role_changes'));
  if not public.has_role(auth.uid(), 'emergency_manager') then
    raise exception 'Only an emergency manager can change roles';
  end if;
  if exists (select 1 from public.user_roles where user_id = p_user_id and role = 'emergency_manager')
     and (select count(*) from public.user_roles where role = 'emergency_manager') <= 1 then
    raise exception 'The last emergency manager cannot be removed';
  end if;
  delete from public.user_roles where user_id = p_user_id;
  perform public.write_audit('role.removed', 'user', p_user_id, '{}'::jsonb);
end $function$;