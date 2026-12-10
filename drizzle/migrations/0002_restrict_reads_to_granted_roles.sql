create or replace function public.current_has_access()
returns boolean
language sql
stable security definer
set search_path = public
as $$
  select exists (select 1 from public.user_roles where user_id = auth.uid())
$$;
revoke execute on function public.current_has_access() from public, anon;
grant execute on function public.current_has_access() to authenticated, service_role;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(coalesce(new.email,'user'), '@', 1)))
  on conflict (id) do nothing;
  -- Only the first account gets a role automatically. Everyone else waits for an emergency manager.
  if not exists (select 1 from public.user_roles where role = 'emergency_manager') then
    insert into public.user_roles (user_id, role) values (new.id, 'emergency_manager') on conflict do nothing;
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'disasters','affected_areas','relief_camps','hospitals','suppliers','inventory','inventory_transactions',
    'resource_requests','demand_forecasts','workflow_runs','relief_orders','order_items','approvals',
    'deliveries','delivery_incidents','agent_executions','agent_messages','notifications'
  ] loop
    execute format('drop policy if exists "Signed-in users can read" on public.%I', t);
    execute format('create policy "People with a role can read" on public.%I for select to authenticated using ((select public.current_has_access()))', t);
  end loop;
end $$;

drop policy if exists "Signed-in users can read" on public.audit_logs;
create policy "Operators read all, others their own entries" on public.audit_logs
  for select to authenticated
  using ((select public.current_can_operate()) or actor_id = (select auth.uid()));

drop policy if exists "Signed-in users can read" on public.mcp_tool_logs;
create policy "Operators read all, others their own entries" on public.mcp_tool_logs
  for select to authenticated
  using ((select public.current_can_operate()) or actor_id = (select auth.uid()));

drop policy if exists "Signed-in users read profiles" on public.profiles;
create policy "Own profile or operators" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select public.current_can_operate()));

drop policy if exists "Signed-in users read roles" on public.user_roles;
create policy "Own role or operators" on public.user_roles
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.current_can_operate()));