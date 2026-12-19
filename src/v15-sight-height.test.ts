import { describe, expect, it } from "vitest";
import { GUNS, gunById } from "./ballistics/catalog";
import { applyNote } from "./model";
import { emptyNote, type GunNote } from "./storage";
import { activeOpticDefaults, defaultSightHeightIn } from "./scopes";

const gun = (id: string) => gunById(id);
const AR_IDS = ["f-003", "f-010", "f-089"];
const HANDGUN_HEIGHTS: Record<string, number> = { "f-011": 0.9, "f-111": 0.9, "f-012": 0.95, "f-013": 0.95, "f-083": 0.95 };
const note = (extra: Partial<GunNote>): GunNote => ({ ...emptyNote(), ...extra });

describe("sight height defaults", () => {
  it("standard non-AR rifles default to 1.5 in, AR-15s stay 2.6 in, Mini-14 iron sights stay 0.75 in", () => {
    expect(GUNS).toHaveLength(119);
    for (const id of AR_IDS) expect(gun(id).sh).toBe(2.6);
    expect(gun("f-081").sh).toBe(0.75);
    for (const [id, sh] of Object.entries(HANDGUN_HEIGHTS)) expect(gun(id).sh).toBe(sh);
    const oddballs = [1.85, 1.65, 1.75, 1.8, 2.0, 2.1, 1.48];
    for (const g of GUNS) expect(oddballs).not.toContain(g.sh);
    const standard = GUNS.filter((g) => !AR_IDS.includes(g.id) && g.id !== "f-081" && !(g.id in HANDGUN_HEIGHTS));
    expect(standard.length).toBe(119 - 3 - 1 - 5);
    for (const g of standard) expect(g.sh).toBe(1.5);
    expect(gun("f-014").sh).toBe(1.5);
  });

  it("open sights default to 0.75 in on traditional rifles, 2.6 in on AR-15s, and keep handgun heights", () => {
    for (const g of GUNS.filter((x) => !AR_IDS.includes(x.id) && !(x.id in HANDGUN_HEIGHTS))) {
      expect(defaultSightHeightIn(g, "open")).toBe(0.75);
    }
    for (const id of AR_IDS) expect(defaultSightHeightIn(gun(id), "open")).toBe(2.6);
    for (const [id, sh] of Object.entries(HANDGUN_HEIGHTS)) expect(defaultSightHeightIn(gun(id), "open")).toBe(sh);
  });

  it("scoped defaults to 1.5 in on standard rifles and iron-sight rifles, 2.6 in on AR-15s, 1.5 in on handguns", () => {
    for (const g of GUNS.filter((x) => !AR_IDS.includes(x.id))) expect(defaultSightHeightIn(g, "scoped")).toBe(1.5);
    for (const id of AR_IDS) expect(defaultSightHeightIn(gun(id), "scoped")).toBe(2.6);
  });

  it("applyNote uses 0.75 in for rifle open sights when sight height is blank", () => {
    const rifle = gun("f-014");
    expect(applyNote(rifle, note({ opticKind: "open" })).sh).toBe(0.75);
    expect(applyNote(rifle, note({ opticKind: "scoped" })).sh).toBe(1.5);
    expect(applyNote(rifle, undefined).sh).toBe(1.5);
    expect(applyNote(gun("f-081"), note({ opticKind: "scoped" })).sh).toBe(1.5);
    expect(applyNote(gun("f-003"), note({ opticKind: "open" })).sh).toBe(2.6);
    expect(applyNote(gun("f-011"), note({ opticKind: "open" })).sh).toBe(0.9);
    expect(applyNote(gun("f-083"), note({ opticKind: "scoped" })).sh).toBe(1.5);
  });

  it("applyNote honors a sight height the user typed, for open sights and scoped", () => {
    const rifle = gun("f-014");
    expect(applyNote(rifle, note({ opticKind: "open", sightHeightIn: "0.9" })).sh).toBe(0.9);
    expect(applyNote(rifle, note({ opticKind: "scoped", sightHeightIn: "1.8" })).sh).toBe(1.8);
  });

  it("the defaults notice reports 0.75 in for open sights and 1.5 in for scoped rifles", () => {
    const rifle = gun("f-014");
    expect(activeOpticDefaults(rifle, note({ opticKind: "open" }), null).items).toContain("sight height (0.75 in)");
    expect(activeOpticDefaults(rifle, note({ opticKind: "scoped" }), null).items).toContain("sight height (1.5 in)");
    expect(activeOpticDefaults(applyNote(rifle, note({ opticKind: "open" })), note({ opticKind: "open" }), null).items).toContain("sight height (0.75 in)");
    expect(activeOpticDefaults(gun("f-003"), note({ opticKind: "open" }), null).items).toContain("sight height (2.6 in)");
    expect(activeOpticDefaults(rifle, note({ opticKind: "open", sightHeightIn: "0.9" }), null).items.some((i) => i.startsWith("sight height"))).toBe(false);
  });
});
