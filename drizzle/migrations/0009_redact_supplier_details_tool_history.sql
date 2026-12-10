CREATE OR REPLACE FUNCTION public.redact_supplier_tool_history()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF NEW.tool_name = 'get_supplier_details' AND NEW.output IS NOT NULL THEN
    NEW.output := jsonb_build_object(
      'supplier_id', NEW.output -> 'supplier_id',
      'supplier_name', NEW.output -> 'supplier_name',
      'contact_details_redacted', true
    );
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.redact_supplier_tool_history() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER redact_supplier_details_history
BEFORE INSERT OR UPDATE ON public.mcp_tool_logs
FOR EACH ROW EXECUTE FUNCTION public.redact_supplier_tool_history();