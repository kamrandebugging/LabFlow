import { describe, expect, it } from "vitest";

import {
  formatInvoiceId,
  formatMoney,
  formatPKR,
  groupThousands,
} from "../../lib/format";

// Task 20: one money formatter with thousands separators, one invoice ID format.
describe("task 20 formatting", () => {
  it("groups thousands without rounding", () => {
    expect(formatMoney("32200.00")).toBe("PKR 32,200.00");
    expect(formatMoney("1234567.5")).toBe("PKR 1,234,567.5");
    expect(formatMoney("950.00")).toBe("PKR 950.00");
    expect(formatMoney("-1500.00")).toBe("PKR -1,500.00");
    expect(formatMoney("32200.00", "ur")).toBe("روپے 32,200.00");
    expect(formatPKR(5650)).toBe("PKR 5,650");
  });

  it("leaves non-numeric values untouched", () => {
    expect(groupThousands("abc")).toBe("abc");
    expect(formatMoney(null)).toBe("—");
  });

  it("never shows a raw UUID fragment as an invoice ID", () => {
    expect(
      formatInvoiceId({ id: "db809c81-7a3e-4c1b-9b1e-1234567890ab" }),
    ).toBe("INV-DB809C81");
    expect(
      formatInvoiceId({ id: "db809c81-7a3e", invoice_number: "INV-0042" }),
    ).toBe("INV-0042");
  });
});
