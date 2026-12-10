create or replace function public.reserve_inventory(p_inventory_id uuid, p_quantity numeric, p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_inv public.inventory; v_order public.relief_orders; v_product public.products; v_limit numeric; v_value numeric; v_prior numeric; v_tx uuid; v_ordered numeric; v_reserved numeric;
begin
  if not public.current_can_operate() then raise exception 'Not authorised: coordinator or manager role required'; end if;
  if p_quantity is null or p_quantity <= 0 or p_quantity::text in ('NaN','Infinity','-Infinity') then raise exception 'Quantity must be positive and finite'; end if;
  select * into v_order from public.relief_orders where id = p_order_id for update;
  if not found then raise exception 'Relief order not found'; end if;
  if v_order.status not in ('proposed','pending_approval','approved','reserved') then raise exception 'Order status % does not allow reservation', v_order.status; end if;
  select * into v_inv from public.inventory where id = p_inventory_id for update;
  if not found then raise exception 'Inventory record not found'; end if;
  if not ((v_order.source_type = 'warehouse' and v_inv.warehouse_id is not distinct from v_order.warehouse_id and v_inv.warehouse_id is not null)
    or (v_order.source_type = 'supplier' and v_inv.supplier_id is not distinct from v_order.supplier_id and v_inv.supplier_id is not null)) then
    raise exception 'Inventory source does not match the relief order';
  end if;
  select coalesce(sum(quantity), 0) into v_ordered from public.order_items where order_id = p_order_id and product_id = v_inv.product_id;
  if v_ordered <= 0 then raise exception 'Product is not listed in the relief order'; end if;
  select coalesce(sum(t.quantity_change), 0) into v_reserved
    from public.inventory_transactions t join public.inventory i on i.id = t.inventory_id
    where t.reference_type = 'relief_order' and t.reference_id = p_order_id and t.transaction_type = 'reserve' and i.product_id = v_inv.product_id;
  if v_reserved + p_quantity > v_ordered then raise exception 'Reservation exceeds ordered quantity: % ordered, % already reserved, % requested', v_ordered, v_reserved, p_quantity; end if;
  select * into v_product from public.products where id = v_inv.product_id;
  if v_order.status not in ('approved','reserved') then
    select auto_reserve_cost_limit into v_limit from public.settings limit 1;
    select coalesce(sum(t.quantity_change * coalesce(i.unit_price, p.unit_cost)), 0) into v_prior
    from public.inventory_transactions t
    join public.inventory i on i.id = t.inventory_id
    join public.products p on p.id = i.product_id
    where t.reference_type = 'relief_order' and t.reference_id = p_order_id and t.transaction_type = 'reserve';
    v_value := v_prior + p_quantity * coalesce(v_inv.unit_price, v_product.unit_cost);
    if v_value > coalesce(v_limit, 0) then
      raise exception 'Approval required: reservation value % exceeds the configured threshold % and the order is not approved', v_value, v_limit;
    end if;
  end if;
  if v_inv.quantity - v_inv.reserved_quantity < p_quantity then
    raise exception 'Insufficient stock: % available, % requested', v_inv.quantity - v_inv.reserved_quantity, p_quantity;
  end if;
  update public.inventory set reserved_quantity = reserved_quantity + p_quantity, updated_at = now() where id = p_inventory_id;
  insert into public.inventory_transactions (inventory_id, quantity_change, transaction_type, reference_type, reference_id, actor_id)
  values (p_inventory_id, p_quantity, 'reserve', 'relief_order', p_order_id, auth.uid()) returning id into v_tx;
  perform public.write_audit('inventory.reserved', 'inventory', p_inventory_id, jsonb_build_object('quantity', p_quantity, 'order_id', p_order_id));
  return jsonb_build_object('reservation_id', v_tx, 'reserved_quantity', p_quantity, 'reservation_status', 'reserved');
end $$;