import { describe, expect, it } from "vitest";
import { toolLogOutput } from "@/lib/resq/tools/log-output";

describe("supplier lookup history", () => {
  it("keeps only supplier identifiers, without changing the caller's result", () => {
    const result = {
      supplier_id: "supplier-1",
      supplier_name: "Relief supplier",
      address: "Private contact address",
      contact_information: { phone: "+91-555-0100", email: "contact@example.test" },
      contact_phone: "+91-555-0100",
      contact_email: "contact@example.test",
      inventory: [{ description: "contact@example.test" }],
    };
    expect(toolLogOutput("get_supplier_details", result)).toEqual({
      supplier_id: "supplier-1", supplier_name: "Relief supplier", contact_details_redacted: true,
    });
    expect(result.contact_information.email).toBe("contact@example.test");
    expect(result.address).toBe("Private contact address");
  });

  it("never creates a contact-bearing preview for oversized supplier results", () => {
    expect(toolLogOutput("get_supplier_details", {
      supplier_id: "supplier-1", supplier_name: "Relief supplier",
      inventory: "x".repeat(7000), contact_information: { email: "contact@example.test" },
    })).toEqual({ supplier_id: "supplier-1", supplier_name: "Relief supplier", contact_details_redacted: true });
  });

  it("preserves other tools' diagnostic results", () => {
    expect(toolLogOutput("check_inventory", { available_quantity: 25 })).toEqual({ available_quantity: 25 });
  });
});