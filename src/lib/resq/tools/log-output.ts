import type { JsonObject } from "./types";

/** Supplier lookups stay complete for the caller; shared history stores identifiers only. */
export function toolLogOutput(name: string, result: JsonObject): JsonObject {
  if (name === "get_supplier_details") {
    return {
      supplier_id: result["supplier_id"] ?? null,
      supplier_name: result["supplier_name"] ?? null,
      contact_details_redacted: true,
    };
  }
  const text = JSON.stringify(result);
  return text.length <= 6000 ? result : { truncated: true, preview: text.slice(0, 6000) };
}