drop policy if exists "Operators read all, others their own entries" on public.audit_logs;
create policy "Operators read all, people with a role their own entries" on public.audit_logs
  for select to authenticated
  using ((select public.current_can_operate()) or (actor_id = (select auth.uid()) and (select public.current_has_access())));

drop policy if exists "Operators read all, others their own entries" on public.mcp_tool_logs;
create policy "Operators read all, people with a role their own entries" on public.mcp_tool_logs
  for select to authenticated
  using ((select public.current_can_operate()) or (actor_id = (select auth.uid()) and (select public.current_has_access())));

update public.settings set auto_reserve_cost_limit = least(greatest(auto_reserve_cost_limit, 0), 50000);
alter table public.settings
  add constraint settings_auto_reserve_ceiling check (auto_reserve_cost_limit >= 0 and auto_reserve_cost_limit <= 50000),
  add constraint settings_speed_range check (sim_speed_factor between 1 and 600),
  add constraint settings_share_range check (min_essential_share >= 0 and min_essential_share <= 1),
  add constraint settings_horizon_range check (planning_horizon_days between 1 and 30);

drop policy if exists "Managers change settings" on public.settings;
revoke update on public.settings from authenticated;

create or replace function public.update_settings(
  p_auto_reserve_cost_limit numeric,
  p_sim_speed_factor integer,
  p_min_essential_share numeric,
  p_planning_horizon_days integer
) returns void language plpgsql security definer set search_path = public as $$
declare v_old public.settings;
begin
  if not public.has_role(auth.uid(), 'emergency_manager') then raise exception 'Only an emergency manager can change settings'; end if;
  if p_auto_reserve_cost_limit is null or p_auto_reserve_cost_limit < 0 or p_auto_reserve_cost_limit > 50000 then
    raise exception 'The auto-reserve limit must be between 0 and 50000';
  end if;
  if p_sim_speed_factor is null or p_sim_speed_factor not between 1 and 600 then raise exception 'Simulation speed must be between 1 and 600'; end if;
  if p_min_essential_share is null or p_min_essential_share < 0 or p_min_essential_share > 1 then raise exception 'Minimum essential share must be between 0 and 100 percent'; end if;
  if p_planning_horizon_days is null or p_planning_horizon_days not between 1 and 30 then raise exception 'Planning horizon must be between 1 and 30 days'; end if;
  select * into v_old from public.settings where id for update;
  update public.settings set
    auto_reserve_cost_limit = p_auto_reserve_cost_limit,
    sim_speed_factor = p_sim_speed_factor,
    min_essential_share = p_min_essential_share,
    planning_horizon_days = p_planning_horizon_days,
    updated_at = now()
  where id;
  perform public.write_audit('settings.updated', 'settings', null, jsonb_build_object(
    'before', jsonb_build_object('auto_reserve_cost_limit', v_old.auto_reserve_cost_limit, 'sim_speed_factor', v_old.sim_speed_factor, 'min_essential_share', v_old.min_essential_share, 'planning_horizon_days', v_old.planning_horizon_days),
    'after', jsonb_build_object('auto_reserve_cost_limit', p_auto_reserve_cost_limit, 'sim_speed_factor', p_sim_speed_factor, 'min_essential_share', p_min_essential_share, 'planning_horizon_days', p_planning_horizon_days)));
end $$;
revoke execute on function public.update_settings(numeric, integer, numeric, integer) from public, anon;
grant execute on function public.update_settings(numeric, integer, numeric, integer) to authenticated, service_role;