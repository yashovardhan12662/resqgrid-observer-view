
alter table public.inventory add column baseline_quantity numeric;
update public.inventory set baseline_quantity = quantity;

create or replace function public.reset_simulation()
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role(auth.uid(), 'emergency_manager') then raise exception 'Only an emergency manager can reset the simulated scenario'; end if;
  delete from public.relief_orders where is_simulated = false;
  delete from public.routes where is_simulated = false;
  delete from public.workflow_runs where true;
  delete from public.demand_forecasts where true;
  delete from public.inventory_transactions where true;
  delete from public.road_closures where is_simulated = false;
  update public.road_closures set active = true where is_simulated;
  update public.inventory set quantity = coalesce(baseline_quantity, quantity), reserved_quantity = 0, updated_at = now() where true;
  update public.vehicles v set status = 'available', incident_details = null, speed_kmh = 0, updated_at = now(),
    lat = coalesce((select w.lat from public.warehouses w where w.id = v.home_warehouse_id), v.lat),
    lng = coalesce((select w.lng from public.warehouses w where w.id = v.home_warehouse_id), v.lng)
  where true;
  update public.vehicles set status = 'in_transit' where id in ('70000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000002');
  update public.vehicles set status = 'maintenance' where id = '70000000-0000-0000-0000-000000000010';
  update public.relief_orders set status = 'dispatched', updated_at = now() where id in ('90000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000002');
  update public.relief_orders set status = 'delivered', updated_at = now() where id = '90000000-0000-0000-0000-000000000003';
  update public.relief_orders set status = 'pending_approval', updated_at = now() where id = '90000000-0000-0000-0000-000000000004';
  update public.approvals set status = 'approved', decided_by = null, decision_note = 'Pre-approved in the simulated scenario' where id in ('91000000-0000-0000-0000-000000000001', '91000000-0000-0000-0000-000000000002', '91000000-0000-0000-0000-000000000003');
  update public.approvals set status = 'pending', decided_by = null, decision_note = null, decided_at = null where id = '91000000-0000-0000-0000-000000000004';
  update public.routes set status = 'active' where id in ('92000000-0000-0000-0000-000000000001', '92000000-0000-0000-0000-000000000002');
  update public.routes set status = 'completed' where id = '92000000-0000-0000-0000-000000000003';
  update public.deliveries set route_id = '92000000-0000-0000-0000-000000000001', status = 'in_transit', progress_base = 0.2, progress_started_at = now(), sim_duration_s = 300, delay_minutes = 0, delay_reason = null, received_quantity = null, recipient_id = null, evidence_reference = null, delivered_at = null
    where id = '93000000-0000-0000-0000-000000000001';
  update public.deliveries set route_id = '92000000-0000-0000-0000-000000000002', status = 'blocked', progress_base = 0.55, progress_started_at = null, sim_duration_s = 90, delay_minutes = 45, delay_reason = 'Simulated: Chaderghat causeway submerged ahead of the vehicle', received_quantity = null, recipient_id = null, evidence_reference = null, delivered_at = null
    where id = '93000000-0000-0000-0000-000000000002';
  delete from public.delivery_incidents where is_simulated = false;
  update public.delivery_incidents set status = 'open' where is_simulated;
  update public.resource_requests set status = 'open' where is_simulated;
  update public.resource_requests set status = 'allocated' where camp_id = 'c0000000-0000-0000-0000-000000000003' and product_id = 'f0000000-0000-0000-0000-000000000001';
  update public.resource_requests set status = 'fulfilled' where camp_id = 'c0000000-0000-0000-0000-000000000003' and product_id = 'f0000000-0000-0000-0000-000000000005';
  delete from public.notifications where true;
  insert into public.notifications (event, title, body, severity, entity_type, entity_id) values
    ('disaster.detected', 'Flood emergency registered (simulated)', 'Musi River Flood scenario reset for demonstration.', 'critical', 'disaster', 'd0000000-0000-0000-0000-000000000001'),
    ('delivery.delayed', 'Delivery blocked at Chaderghat (simulated)', 'TS-09 Truck 02 is held short of the submerged causeway.', 'warning', 'delivery', '93000000-0000-0000-0000-000000000002');
  perform public.write_audit('scenario.reset', 'disaster', 'd0000000-0000-0000-0000-000000000001', '{"note":"Simulated scenario reset to its starting state"}'::jsonb);
end $$;
revoke execute on function public.reset_simulation() from public, anon;
grant execute on function public.reset_simulation() to authenticated, service_role;
