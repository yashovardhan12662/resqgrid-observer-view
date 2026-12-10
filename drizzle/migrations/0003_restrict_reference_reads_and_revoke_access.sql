do $$
declare t text;
begin
  foreach t in array array['road_closures','warehouses','settings','routes','vehicles','vehicle_locations','products'] loop
    execute format('drop policy if exists "Signed-in users can read" on public.%I', t);
    execute format('drop policy if exists "People with a role can read" on public.%I', t);
    execute format('create policy "People with a role can read" on public.%I for select to authenticated using ((select public.current_has_access()))', t);
  end loop;
end $$;

create or replace function public.revoke_user_access(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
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

revoke execute on function public.revoke_user_access(uuid) from public, anon;
grant execute on function public.revoke_user_access(uuid) to authenticated, service_role;