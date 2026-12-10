import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import type { Database } from "@/integrations/supabase/types";
import { invokeTool } from "@/lib/resq/tools/registry";
import { getSupplierDetails } from "@/lib/resq/tools/supply";

describe("supplier history across callers", () => {
  it.each(["console", "agent", "mcp"] as const)("redacts %s history without redacting the lookup result", async (source) => {
    const supplier = {
      supplier_id: "supplier-1", supplier_name: "Relief supplier",
      address: "Private supplier address",
      contact_information: { email: "contact@example.test", phone: "+91-555-0100" },
    };
    let savedBody = "";
    const db = createClient<Database>("https://example.test", "test-publishable-key", {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: async (_url, init) => {
        savedBody = typeof init?.body === "string" ? init.body : "";
        return new Response(null, { status: 201 });
      } },
    });
    const lookup = vi.spyOn(getSupplierDetails, "run").mockResolvedValue(supplier);
    try {
      const outcome = await invokeTool({ db, userId: "test-actor", source }, "get_supplier_details", { supplier_id: "supplier-1" });
      expect(outcome.ok && outcome.result).toEqual(supplier);
      expect(savedBody).toContain('"contact_details_redacted":true');
      expect(savedBody).toContain('"supplier_id":"supplier-1"');
      expect(savedBody).not.toContain("contact@example.test");
      expect(savedBody).not.toContain("+91-555-0100");
      expect(savedBody).not.toContain("Private supplier address");
    } finally {
      lookup.mockRestore();
    }
  });
});