import { useEffect, useState } from "react";
import { LIMITS } from "./limits";
import { useField } from "./model";
import { InputRow } from "./components/Clear";
import { distLabel, displayDist, parseDist } from "./units";
import { libraryGuns, libraryLoads } from "./ballistics/catalog";
import {
  applyLoadout,
  checkLoadoutPair,
  deleteLoadout,
  editLoadout,
  gunPlatform,
  loadoutLabel,
  saveCurrentAsLoadout,
  suggestLoadoutName,
  type LoadoutDraft,
} from "./loadouts";
import { effectiveOpticKind, opticMissingFields } from "./scopes";
import type { OpticKind, SavedLoadout } from "./storage";
import { ScopePicker } from "./components/ScopePicker";

type FormState = {
  name: string;
  opticKind: OpticKind;
  scopeId: string;
  scopeName: string;
  sight: string;
  zero: string;
  unit: "MOA" | "MIL";
  click: string;
  notes: string;
};

function toDisplayDist(yd: number, unit: "yd" | "m"): string {
  return String(Math.round(displayDist(yd, unit) * 10) / 10);
}

function formFromLoadout(lo: SavedLoadout, distUnit: "yd" | "m"): FormState {
  return {
    name: lo.name,
    opticKind: lo.opticKind === "open" ? "open" : "scoped",
    scopeId: lo.scopeId ?? "",
    scopeName: lo.scopeName ?? "",
    sight: String(Math.round(lo.sightHeightIn * 100) / 100),
    zero: toDisplayDist(lo.zeroYd, distUnit),
    unit: lo.turretUnit,
    click: String(lo.clickSize),
    notes: lo.notes ?? "",
  };
}

function draftFrom(form: FormState, distUnit: "yd" | "m"): LoadoutDraft {
  const zeroShown = parseFloat(form.zero);
  return {
    name: form.name,
    opticKind: form.opticKind,
    scopeId: form.opticKind === "open" ? "" : form.scopeId,
    scopeName: form.opticKind === "open" ? "" : form.scopeName,
    sightHeightIn: parseFloat(form.sight),
    zeroYd: Number.isFinite(zeroShown) ? parseDist(zeroShown, distUnit) : NaN,
    turretUnit: form.unit,
    clickSize: parseFloat(form.click),
    notes: form.notes,
  };
}

function formMissingFields(form: FormState): string[] {
  return opticMissingFields({
    opticKind: form.opticKind,
    scopeId: form.scopeId,
    scopeName: form.scopeName,
    sightHeightIn: form.sight,
    zeroYd: form.zero,
    turretUnit: form.unit,
    clickValue: form.click,
    customMv: "",
    notes: form.notes,
  });
}

function LoadoutForm({
  form,
  setForm,
  idPrefix,
  locked,
}: {
  form: FormState;
  setForm: (f: FormState) => void;
  idPrefix: string;
  locked: boolean;
}) {
  const { settings } = useField();
  const set = (patch: Partial<FormState>) => setForm({ ...form, ...patch });
  return (
    <div className="loadout-form">
      <label className="field">
        <span>Rig name</span>
        <InputRow label={idPrefix + " name"} show={form.name !== ""} disabled={locked} onClear={() => set({ name: "" })}>
          <input value={form.name} maxLength={40} disabled={locked} placeholder="e.g. Deer Rig" onChange={(e) => set({ name: e.target.value })} />
        </InputRow>
      </label>
      <ScopePicker
        opticKind={form.opticKind}
        scopeId={form.scopeId}
        scopeName={form.scopeName}
        preferredAdjUnit={settings.adjUnit}
        locked={locked}
        onChange={(sel) =>
          set({
            opticKind: sel.opticKind,
            scopeId: sel.scopeId,
            scopeName: sel.scopeName,
            ...(sel.turretUnit ? { unit: sel.turretUnit } : {}),
            ...(sel.clickSize != null ? { click: String(sel.clickSize) } : {}),
          })
        }
      />
      <div className="split">
        <label className="field">
          <span>Sight height (in)</span>
          <InputRow label="sight height" show={form.sight !== ""} disabled={locked} onClear={() => set({ sight: "" })}>
            <input
              type="number"
              inputMode="decimal"
              step="0.05"
              min={LIMITS.sightHeightIn[0]}
              max={LIMITS.sightHeightIn[1]}
              disabled={locked}
              value={form.sight}
              onChange={(e) => set({ sight: e.target.value })}
            />
          </InputRow>
        </label>
        <label className="field">
          <span>Zero ({distLabel(settings.distUnit)})</span>
          <InputRow label="zero" show={form.zero !== ""} disabled={locked} onClear={() => set({ zero: "" })}>
            <input
              type="number"
              inputMode="decimal"
              step="1"
              min={LIMITS.zeroYd[0]}
              max={LIMITS.zeroYd[1]}
              disabled={locked}
              value={form.zero}
              onChange={(e) => set({ zero: e.target.value })}
            />
          </InputRow>
        </label>
      </div>
      {form.opticKind === "scoped" ? (
        <div className="split">
          <label className="field">
            <span>Turret unit</span>
            <select value={form.unit} disabled={locked} onChange={(e) => set({ unit: e.target.value === "MIL" ? "MIL" : "MOA" })}>
              <option value="MOA">MOA</option>
              <option value="MIL">MIL</option>
            </select>
          </label>
          <label className="field">
            <span>Click size</span>
            <InputRow label="click size" show={form.click !== ""} disabled={locked} onClear={() => set({ click: "" })}>
              <input
                type="number"
                inputMode="decimal"
                step="0.05"
                min={LIMITS.clickValue[0]}
                max={LIMITS.clickValue[1]}
                disabled={locked}
                value={form.click}
                onChange={(e) => set({ click: e.target.value })}
              />
            </InputRow>
          </label>
        </div>
      ) : null}
      <label className="field">
        <span>Notes (optional)</span>
        <InputRow label="notes" show={form.notes !== ""} disabled={locked} onClear={() => set({ notes: "" })}>
          <input value={form.notes} maxLength={200} disabled={locked} placeholder="e.g. cold bore 0.5 in high" onChange={(e) => set({ notes: e.target.value })} />
        </InputRow>
      </label>
    </div>
  );
}

/** Compact 1-tap quick-load bar at the top of Rig > Firearm when the user has 1+ valid saved rigs in My Safe. */
export function QuickLoadBar() {
  const field = useField();
  const { safe, session, settings } = field;
  const [notice, setNotice] = useState<string | null>(null);
  const locked = settings.lockFirearm;
  const validRigs = safe.loadouts.filter((lo) => checkLoadoutPair(safe, lo.gunId, lo.loadId).ok);
  if (validRigs.length === 0) return null;

  const loadOne = (lo: SavedLoadout) => {
    if (locked) return;
    const res = applyLoadout(safe, session, lo.id);
    if (!res.ok) {
      setNotice(res.reason);
      return;
    }
    field.setSafe(res.safe);
    field.setSession(res.session);
    setNotice(null);
  };

  return (
    <section className="card quick-load-bar" aria-label="Quick-load from My Safe">
      <div className="quick-load-head">
        <h2>Quick-load from My Safe</h2>
        <button type="button" className="ghost small" onClick={() => field.setSession({ rigView: "safe" })}>
          Manage in My Safe
        </button>
      </div>
      <div className="quick-load-chips">
        {validRigs.map((lo) => {
          const active = field.activeLoadout?.id === lo.id;
          return (
            <button
              key={lo.id}
              type="button"
              className={active ? "chip seg-on" : "chip"}
              aria-pressed={active}
              disabled={locked}
              onClick={() => loadOne(lo)}
            >
              {loadoutLabel(lo)}
            </button>
          );
        })}
      </div>
      {notice ? <p className="rule std" role="alert">{notice}</p> : null}
    </section>
  );
}

/** Save the active Rig > Firearm setup (firearm + ammo + complete optic/sight specs) into My Safe. */
export function SaveToSafeCard() {
  const field = useField();
  const { safe, session, settings, gun, load } = field;
  const locked = settings.lockFirearm;
  const [rigName, setRigName] = useState("");
  const [rigNotes, setRigNotes] = useState("");
  const [banner, setBanner] = useState<{ tone: "info" | "error"; text: string } | null>(null);

  const note = gun ? field.noteFor(gun.id) : undefined;
  const defaultName = gun
    ? suggestLoadoutName(gun, effectiveOpticKind(note) === "scoped" ? note?.scopeName || undefined : undefined) ||
      (load ? gun.name + " · " + load.name : gun.name)
    : "";

  useEffect(() => {
    setBanner(null);
  }, [session.gunId, session.loadId]);

  if (!gun || !load) return null;

  const pairCheck = checkLoadoutPair(safe, gun.id, load.id);
  const missing = opticMissingFields(note);
  const canSave = !locked && pairCheck.ok && missing.length === 0;

  const save = () => {
    if (locked) return;
    if (!pairCheck.ok) {
      setBanner({ tone: "error", text: pairCheck.reason });
      return;
    }
    if (missing.length > 0) {
      setBanner({ tone: "error", text: "Complete optic & sight setup above before saving to My Safe: " + missing.join(", ") + "." });
      return;
    }
    const kind = effectiveOpticKind(note);
    const draft: LoadoutDraft = {
      name: rigName.trim() || defaultName,
      opticKind: kind,
      scopeId: kind === "open" ? "" : (note?.scopeId ?? ""),
      scopeName: kind === "open" ? "" : (note?.scopeName ?? ""),
      sightHeightIn: parseFloat(note?.sightHeightIn ?? ""),
      zeroYd: parseFloat(note?.zeroYd ?? ""),
      turretUnit: note?.turretUnit === "MIL" ? "MIL" : "MOA",
      clickSize: parseFloat(note?.clickValue ?? ""),
      notes: rigNotes,
    };
    const res = saveCurrentAsLoadout(safe, session, draft);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.reason });
      return;
    }
    field.setSafe(res.safe);
    field.setSession({ activeLoadoutId: res.loadout.id });
    setRigName("");
    setRigNotes("");
    setBanner({ tone: "info", text: 'Saved "' + res.loadout.name + '" to My Safe.' });
  };

  return (
    <div className="save-to-safe-box">
      <h3 className="section-head">Save to My Safe</h3>
      <p className="hint">
        Save this firearm, ammo, and optic setup to My Safe for 1-tap loading. You can save multiple setups for the same firearm.
      </p>
      {missing.length > 0 ? (
        <p className="hint optic-missing" role="status">
          Required before saving to My Safe: {missing.join(", ")}. (You can still use Hold and Card manually without saving.)
        </p>
      ) : null}
      {!pairCheck.ok ? <p className="rule std" role="alert">{pairCheck.reason}</p> : null}
      <div className="split">
        <label className="field">
          <span>Saved rig name</span>
          <InputRow label="saved rig name" show={rigName !== ""} disabled={locked} onClear={() => setRigName("")}>
            <input
              value={rigName}
              maxLength={40}
              disabled={locked}
              placeholder={defaultName || "e.g. Deer Rig"}
              onChange={(e) => setRigName(e.target.value)}
            />
          </InputRow>
        </label>
        <label className="field">
          <span>Notes (optional)</span>
          <InputRow label="saved rig notes" show={rigNotes !== ""} disabled={locked} onClear={() => setRigNotes("")}>
            <input
              value={rigNotes}
              maxLength={200}
              disabled={locked}
              placeholder="e.g. cold bore 0.5 in high"
              onChange={(e) => setRigNotes(e.target.value)}
            />
          </InputRow>
        </label>
      </div>
      <button type="button" className="primary reset" disabled={!canSave} onClick={save}>
        Save to My Safe
      </button>
      {banner ? (
        <p className={banner.tone === "error" ? "rule std" : "banner info"} role={banner.tone === "error" ? "alert" : "status"}>
          {banner.text}
        </p>
      ) : null}
    </div>
  );
}

/** Primary section inside Rig > My Safe: manage saved rigs grouped by platform (Load, Edit, Delete only). */
export function SavedRigsSection() {
  const field = useField();
  const { safe, session, settings } = field;
  const locked = settings.lockFirearm;
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<FormState | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ tone: "info" | "error"; text: string } | null>(null);

  const guns = libraryGuns(safe);
  const loads = libraryLoads(safe);
  const active = field.activeLoadout;

  const startEdit = (lo: SavedLoadout) => {
    if (locked) return;
    setEditingId(lo.id);
    setEditForm(formFromLoadout(lo, settings.distUnit));
    setConfirmDelete(null);
    setBanner(null);
  };

  const commitEdit = () => {
    if (!editingId || !editForm || locked) return;
    const missing = formMissingFields(editForm);
    if (missing.length > 0) {
      setBanner({ tone: "error", text: "Complete required optic fields before saving: " + missing.join(", ") + "." });
      return;
    }
    const res = editLoadout(safe, editingId, draftFrom(editForm, settings.distUnit));
    if (!res.ok) {
      setBanner({ tone: "error", text: res.reason });
      return;
    }
    if (active?.id === res.loadout.id) {
      const applied = applyLoadout(res.safe, session, res.loadout.id);
      if (applied.ok) {
        field.setSafe(applied.safe);
        field.setSession(applied.session);
      } else {
        field.setSafe(res.safe);
      }
    } else {
      field.setSafe(res.safe);
    }
    setEditingId(null);
    setEditForm(null);
    setBanner({ tone: "info", text: 'Updated "' + res.loadout.name + '".' });
  };

  const loadOne = (lo: SavedLoadout) => {
    if (locked) return;
    const res = applyLoadout(safe, session, lo.id);
    if (!res.ok) {
      setBanner({ tone: "error", text: res.reason });
      return;
    }
    field.setSafe(res.safe);
    field.setSession(res.session);
    setBanner({ tone: "info", text: 'Loaded "' + lo.name + '".' });
  };

  function remove(lo: SavedLoadout) {
    if (locked) {
      return;
    }
    field.setSafe(deleteLoadout(safe, lo.id));
    if (session.activeLoadoutId === lo.id) field.setSession({ activeLoadoutId: null });
    setConfirmDelete(null);
    if (editingId === lo.id) {
      setEditingId(null);
      setEditForm(null);
    }
    setBanner({ tone: "info", text: 'Deleted "' + lo.name + '".' });
  };

  const rifles = safe.loadouts.filter((lo) => gunPlatform(guns.find((g) => g.id === lo.gunId)) === "rifle");
  const handguns = safe.loadouts.filter((lo) => gunPlatform(guns.find((g) => g.id === lo.gunId)) === "handgun");
  const groups: { key: string; title: string; items: SavedLoadout[] }[] = [
    { key: "rifles", title: "Rifles", items: rifles },
    { key: "handguns", title: "Handguns", items: handguns },
  ].filter((g) => g.items.length > 0);

  return (
    <div className="saved-rigs-section">
      <h3 className="section-head">Saved Rigs</h3>
      <p className="hint">
        Load, edit, or delete your saved setups here. Build and save new rigs on <strong>Rig &gt; Firearm</strong>.
      </p>
      {locked ? <p className="rule std" role="note">Field lock is on. Unlock to load, save, edit, or delete saved rigs.</p> : null}
      {banner ? (
        <p className={banner.tone === "error" ? "rule std" : "banner info"} role={banner.tone === "error" ? "alert" : "status"}>
          {banner.text}
        </p>
      ) : null}

      {safe.loadouts.length === 0 ? (
        <div className="empty-rigs-box">
          <p className="hint">No saved rigs in My Safe yet. Build a setup on Rig &gt; Firearm and tap Save to My Safe.</p>
          <button type="button" className="ghost" onClick={() => field.setSession({ rigView: "setup" })}>
            Go to Rig &gt; Firearm
          </button>
        </div>
      ) : (
        groups.map((grp) => (
          <div key={grp.key} className="safe-platform-group">
            <h4 className="safe-group-head">{grp.title}</h4>
            <ul className="loadout-list">
              {grp.items.map((lo) => {
                const gun = guns.find((g) => g.id === lo.gunId);
                const load = loads.find((l) => l.id === lo.loadId);
                const check = checkLoadoutPair(safe, lo.gunId, lo.loadId);
                const isActive = active?.id === lo.id;
                const zeroShown = Math.round(displayDist(lo.zeroYd, settings.distUnit));
                return (
                  <li key={lo.id} className={isActive ? "loadout-card active" : "loadout-card"}>
                    <div className="loadout-head">
                      <strong>{lo.name}</strong>
                      {isActive ? <span className="pill">Active</span> : null}
                    </div>
                    <p className="loadout-meta">
                      {gun ? gun.name : "Missing firearm"} · {load ? load.name : "Missing ammo"}
                    </p>
                    <p className="loadout-specs">
                      {lo.opticKind === "open"
                        ? "Open sights · "
                        : lo.scopeName
                          ? lo.scopeName + " · "
                          : ""}
                      Sight {lo.sightHeightIn} in · Zero {zeroShown} {distLabel(settings.distUnit)}
                      {lo.opticKind === "open" ? "" : " · " + lo.clickSize + " " + lo.turretUnit}
                    </p>
                    {lo.notes ? <p className="hint">{lo.notes}</p> : null}
                    {!check.ok ? <p className="hint loadout-problem">{check.reason}</p> : null}
                    {editingId === lo.id && editForm ? (
                      <div className="loadout-edit">
                        <LoadoutForm form={editForm} setForm={setEditForm} idPrefix="Edit rig" locked={locked} />
                        <div className="split">
                          <button type="button" className="primary" onClick={commitEdit} disabled={locked}>
                            Save changes
                          </button>
                          <button
                            type="button"
                            className="ghost"
                            onClick={() => {
                              setEditingId(null);
                              setEditForm(null);
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="loadout-actions">
                        <button type="button" className="primary" onClick={() => loadOne(lo)} disabled={locked || !check.ok}>
                          Load
                        </button>
                        <button type="button" className="ghost" onClick={() => startEdit(lo)} disabled={locked}>
                          Edit
                        </button>
                        {confirmDelete === lo.id ? (
                          <button type="button" className="danger" onClick={() => remove(lo)} disabled={locked}>Confirm delete</button>
                        ) : (
                          <button type="button" className="ghost" onClick={() => setConfirmDelete(lo.id)} disabled={locked}>
                            Delete
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))
      )}
    </div>
  );
}

/** Backwards-compatible alias for tests or callers referencing LoadoutsPanel directly. */
export function LoadoutsPanel() {
  return (
    <section className="card" aria-labelledby="saved-rigs-heading">
      <h2 id="saved-rigs-heading">Saved Rigs</h2>
      <SavedRigsSection />
    </section>
  );
}

/** Subtle line naming the loaded rig and scope, shown on Rig, Hold, and Card. */
export function LoadoutChip() {
  const { activeLoadout } = useField();
  if (!activeLoadout) return null;
  return <p className="loadout-chip" role="note">Saved rig: {loadoutLabel(activeLoadout)}</p>;
}
