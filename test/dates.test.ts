import { describe, expect, it } from "vitest";
import {
  countdown,
  localToUtc,
  parseLocalInput,
  presetDate,
  resolveDeliveryDate,
  toLocalInput,
  validateDeliveryDate,
} from "../src/dates";
import { validateLetterForm } from "../src/validation";

const NOW = new Date("2026-11-24T10:30:00.000Z");
const NY = "America/New_York";
const HCM = "Asia/Ho_Chi_Minh"; // UTC+7, no DST

describe("validateDeliveryDate", () => {
  it("accepts any time in the future", () => {
    expect(validateDeliveryDate(new Date("2026-11-24T10:30:00.001Z"), NOW)).toBeNull();
    expect(validateDeliveryDate(new Date("2036-11-24T10:30:00.000Z"), NOW)).toBeNull();
  });

  it("rejects now and the past", () => {
    expect(validateDeliveryDate(NOW, NOW)).toMatch(/future/);
    expect(validateDeliveryDate(new Date("2020-01-01T00:00:00Z"), NOW)).toMatch(/future/);
  });

  it("rejects invalid dates", () => {
    expect(validateDeliveryDate(new Date("not a date"), NOW)).toMatch(/valid/);
  });

  it("rejects dates more than 100 years out", () => {
    expect(validateDeliveryDate(new Date("2126-11-24T10:30:00.000Z"), NOW)).toBeNull();
    expect(validateDeliveryDate(new Date("2126-11-24T10:31:00.000Z"), NOW)).toMatch(/100 years/);
  });
});

describe("parseLocalInput (datetime-local values)", () => {
  it("parses valid values, with or without seconds", () => {
    expect(parseLocalInput("2027-05-24T14:30")).toEqual({ year: 2027, month: 5, day: 24, hour: 14, minute: 30 });
    expect(parseLocalInput("2027-05-24T14:30:15")).toEqual({ year: 2027, month: 5, day: 24, hour: 14, minute: 30 });
  });

  it("knows about leap years", () => {
    expect(parseLocalInput("2028-02-29T09:00")).not.toBeNull();
    expect(parseLocalInput("2027-02-29T09:00")).toBeNull();
  });

  it.each(["", "garbage", "2027-05-24", "2027-02-30T10:00", "2027-13-01T10:00", "2027-05-24T24:00", "2027-05-24T10:60"])(
    "rejects %j",
    (value) => expect(parseLocalInput(value)).toBeNull(),
  );
});

describe("time zones", () => {
  it("converts wall-clock time in a zone to UTC", () => {
    const may24at9 = { year: 2027, month: 5, day: 24, hour: 9, minute: 0 };
    expect(localToUtc(may24at9, "UTC").toISOString()).toBe("2027-05-24T09:00:00.000Z");
    expect(localToUtc(may24at9, HCM).toISOString()).toBe("2027-05-24T02:00:00.000Z");
    expect(localToUtc({ ...may24at9, month: 1 }, NY).toISOString()).toBe("2027-01-24T14:00:00.000Z"); // EST
    expect(localToUtc({ ...may24at9, month: 7 }, NY).toISOString()).toBe("2027-07-24T13:00:00.000Z"); // EDT
  });

  it("moves a nonexistent DST-gap time forward", () => {
    // 2027-03-14 02:30 doesn't exist in New York (clocks jump 02:00 -> 03:00)
    const date = localToUtc({ year: 2027, month: 3, day: 14, hour: 2, minute: 30 }, NY);
    expect(toLocalInput(date, NY)).toBe("2027-03-14T03:30");
  });

  it("round-trips through the datetime-local format", () => {
    for (const tz of ["UTC", HCM, NY, "Australia/Lord_Howe"]) {
      const date = localToUtc(parseLocalInput("2031-10-05T18:45")!, tz);
      expect(toLocalInput(date, tz)).toBe("2031-10-05T18:45");
    }
  });
});

describe("presets", () => {
  it("adds calendar months, keeping the wall-clock time", () => {
    expect(presetDate(6, NOW, "UTC").toISOString()).toBe("2027-05-24T10:30:00.000Z");
    expect(presetDate(12, NOW, "UTC").toISOString()).toBe("2027-11-24T10:30:00.000Z");
    expect(presetDate(36, NOW, "UTC").toISOString()).toBe("2029-11-24T10:30:00.000Z");
    expect(presetDate(60, NOW, "UTC").toISOString()).toBe("2031-11-24T10:30:00.000Z");
    expect(presetDate(120, NOW, "UTC").toISOString()).toBe("2036-11-24T10:30:00.000Z");
  });

  it("clamps to the end of shorter months", () => {
    expect(presetDate(6, new Date("2026-08-31T09:00:00Z"), "UTC").toISOString()).toBe("2027-02-28T09:00:00.000Z");
    expect(presetDate(6, new Date("2027-08-31T09:00:00Z"), "UTC").toISOString()).toBe("2028-02-29T09:00:00.000Z");
  });

  it("uses the calendar date in the configured zone", () => {
    // 20:00 UTC on Nov 24 is already 03:00 on Nov 25 in Ho Chi Minh City
    const lateEvening = new Date("2026-11-24T20:00:00Z");
    expect(toLocalInput(presetDate(12, lateEvening, HCM), HCM)).toBe("2027-11-25T03:00");
  });

  it("keeps local time across DST changes", () => {
    const jan9amNY = new Date("2027-01-15T14:00:00Z");
    expect(presetDate(6, jan9amNY, NY).toISOString()).toBe("2027-07-15T13:00:00.000Z");
  });
});

describe("resolveDeliveryDate", () => {
  it("resolves presets", () => {
    expect(resolveDeliveryDate("1y", "", NOW, "UTC")).toEqual({ ok: true, date: new Date("2027-11-24T10:30:00.000Z") });
  });

  it("resolves a future custom date in the configured zone", () => {
    expect(resolveDeliveryDate("custom", "2030-01-01T08:00", NOW, HCM)).toEqual({
      ok: true,
      date: new Date("2030-01-01T01:00:00.000Z"),
    });
  });

  it("rejects a custom date in the past, malformed input, and unknown presets", () => {
    const failure = (pattern: RegExp) => ({ ok: false, error: expect.stringMatching(pattern) });
    expect(resolveDeliveryDate("custom", "2026-11-24T10:29", NOW, "UTC")).toEqual(failure(/future/));
    expect(resolveDeliveryDate("custom", "2026-11-24T10:30", NOW, "UTC")).toEqual(failure(/future/));
    expect(resolveDeliveryDate("custom", "", NOW, "UTC")).toEqual(failure(/valid custom date/));
    expect(resolveDeliveryDate("2w", "", NOW, "UTC")).toEqual(failure(/Choose/));
  });
});

describe("validateLetterForm", () => {
  const valid = { subject: "Hi", body: "Dear me", preset: "6m", customDate: "", sealed: true };

  it("accepts a valid letter", () => {
    expect(validateLetterForm(valid, NOW, "UTC")).toEqual({
      ok: true,
      input: { subject: "Hi", body: "Dear me", sealed: true, deliverAt: new Date("2027-05-24T10:30:00.000Z") },
    });
  });

  it("reports every problem at once and keeps the typed values", () => {
    const values = { ...valid, subject: "", body: "   ", preset: "custom", customDate: "2020-01-01T00:00" };
    const result = validateLetterForm(values, NOW, "UTC");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(Object.keys(result.errors).sort()).toEqual(["body", "deliverAt", "subject"]);
    expect(result.values).toEqual(values);
  });
});

describe("countdown", () => {
  const at = (iso: string) => new Date(iso);

  it("counts years and months on the calendar", () => {
    expect(countdown(NOW, presetDate(12, NOW, "UTC"), "UTC")).toBe("in 1 year");
    expect(countdown(NOW, presetDate(14, NOW, "UTC"), "UTC")).toBe("in 1 year, 2 months");
    expect(countdown(NOW, presetDate(120, NOW, "UTC"), "UTC")).toBe("in 10 years");
    expect(countdown(NOW, presetDate(6, NOW, "UTC"), "UTC")).toBe("in 6 months");
  });

  it("says 6 months for a 6-month preset that was clamped to a month end", () => {
    const aug31 = at("2026-08-31T09:00:00Z");
    expect(countdown(aug31, presetDate(6, aug31, "UTC"), "UTC")).toBe("in 6 months");
  });

  it("counts days, hours and minutes when close", () => {
    expect(countdown(NOW, at("2026-12-04T10:30:00Z"), "UTC")).toBe("in 10 days");
    expect(countdown(NOW, at("2026-11-25T13:30:00Z"), "UTC")).toBe("in 1 day, 3 hours");
    expect(countdown(NOW, at("2026-11-24T12:00:00Z"), "UTC")).toBe("in 1 hour, 30 minutes");
    expect(countdown(NOW, at("2026-11-24T10:35:00Z"), "UTC")).toBe("in 5 minutes");
    expect(countdown(NOW, at("2026-11-24T10:30:20Z"), "UTC")).toBe("in less than a minute");
  });

  it("handles the past", () => {
    expect(countdown(NOW, at("2026-11-24T10:00:00Z"), "UTC")).toBe("any moment now");
  });
});
