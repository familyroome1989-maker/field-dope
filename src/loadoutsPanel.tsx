import { useState } from "react";
import { LIMITS } from "./limits";
import { useField } from "./model";
import { InputRow } from "./components/Clear";
import { distLabel, displayDist, parseDist } from "./units";
import { libraryGuns, libraryLoads } from "./ballistics/catalog";
import {
  applyLoadout,
  checkLoadoutPair,
  currentSetupDraft,
  deleteLoadout,
  editLoadout,
  loadoutLabel,
  saveCurrentAsLoadout,
  type LoadoutDraft,
} from "./loadouts";
import type { OpticKind, SavedLoadout } from "./storage";
import { ScopePicker } from "./components/ScopePicker";

type FormState = { name: string; opticKind: OpticKind; scopeId: string; scopeName: string; sight: string; zero: string; unit: "MOA" | "MIL"; click: string; notes: string };

function toDisplayDist(yd: number, unit: "yd" | "m"): string {
  return String(Math.round(displayDist(yd, unit) * 10) / 10);
}

function formFrom(draft: LoadoutDraft, distUnit: "yd" | "m"): FormState {
  return {
    name: draft.name,
    opticKind: draft.opticKind === "open" ? "open" : "scoped",
    scopeId: draft.scopeId ?? "",
    scopeName: draft.scopeName ?? "",
    sight: String(Math.round(draft.sightHeightIn * 100) / 100),
    zero: toDisplayDist(draft.zeroYd, distUnit),
    unit: draft.turretUnit,
    click: String(draft.clickSize),
    notes: draft.notes ?? "",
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

function LoadoutForm({ form, setForm, idPrefix }: { form: FormState; setForm: (f: FormState) => void; idPrefix: string }) {
  const { settings } = useField();
  const set = (patch: Partial<FormState>) => setForm({ ...form, ...patch });
  return (
    <div className="loadout-form">
      <label className="field">
        <span>Loadout name</span>
        <InputRow label="loadout name" show={form.name !== ""} onClear={() => set({ name: "" })}>
          <input type="text" maxLength={40} value={form.name} placeholder="e.g. Deer Rig" autoComplete="off" onChange={(e) => set({ name: e.target.value })} />
        </InputRow>
      </label>
      <ScopePicker
        opticKind={form.opticKind}
        scopeId={form.scopeId}
        scopeName={form.scopeName}
        preferredAdjUnit={settings.adjUnit}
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
          <span>Sight height (in, {LIMITS.sightHeightIn[0]}–{LIMITS.sightHeightIn[1]})</span>
          <input inputMode="decimal" value={form.sight} onChange={(e) => set({ sight: e.target.value })} aria-label={idPrefix + " sight height"} />
        </label>
        <label className="field">
          <span>Zero ({distLabel(settings.distUnit)}, {toDisplayDist(LIMITS.zeroYd[0], settings.distUnit)}–{toDisplayDist(LIMITS.zeroYd[1], settings.distUnit)})</span>
          <input inputMode="decimal" value={form.zero} onChange={(e) => set({ zero: e.target.value })} aria-label={idPrefix + " zero"} />
        </label>
      </div>
      {form.opticKind === "scoped" ? (
        <div className="split">
          <label className="field">
            <span>Click unit</span>
            <select value={form.unit} onChange={(e) => set({ unit: e.target.value === "MIL" ? "MIL" : "MOA" })}>
              <option value="MOA">MOA</option>
              <option value="MIL">MIL</option>
            </select>
          </label>
          <label className="field">
            <span>Click size ({LIMITS.clickValue[0]}–{LIMITS.clickValue[1]})</span>
            <input inputMode="decimal" value={form.click} onChange={(e) => set({ click: e.target.value })} aria-label={idPrefix + " click size"} />
          </label>
        </div>
      ) : null}
      <label className="field">
        <span>Notes (optional)</span>
        <InputRow label="loadout notes" show={form.notes !== ""} onClear={() => set({ notes: "" })}>
          <input type="text" maxLength={200} value={form.notes} placeholder="e.g. Cold bore 1 click high" autoComplete="off" onChange={(e) => set({ notes: e.target.value })} />
        </InputRow>
      </label>
    </div>
  );
}

/** Rig > Loadouts: save the current setup, load a saved one in one tap, edit, or delete. */
export function LoadoutsPanel() {
  const field = useField();
  const { safe, session, settings, gun, load, activeLoadout } = field;
  const locked = settings.lockFirearm;
  const [saving, setSaving] = useState<FormState | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<FormState | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const guns = libraryGuns(safe);
  const loads = libraryLoads(safe);
  const canSave = gun != null && load != null && checkLoadoutPair(safe, gun.id, load.id).ok;

  function startSave() {
    setProblem(null);
    setMessage(null);
    const draft = currentSetupDraft(safe, session);
    if (!draft || !gun || !load) {
      setProblem("Pick a firearm and ammo on Rig > Firearm first, then save them as a loadout.");
      return;
    }
    const check = checkLoadoutPair(safe, gun.id, load.id);
    if (!check.ok) {
      setProblem("This setup can't be saved as a loadout. " + check.reason);
      return;
    }
    setEditingId(null);
    setEditForm(null);
    setSaving(formFrom(draft, settings.distUnit));
  }

  function commitSave() {
    if (!saving) return;
    const result = saveCurrentAsLoadout(safe, session, draftFrom(saving, settings.distUnit));
    if (!result.ok) {
      setProblem(result.reason);
      return;
    }
    field.setSafe(result.safe);
    field.setSession({ activeLoadoutId: result.loadout.id });
    setSaving(null);
    setProblem(null);
    setMessage("Saved \"" + result.loadout.name + "\".");
  }

  function loadOne(lo: SavedLoadout) {
    setMessage(null);
    const result = applyLoadout(safe, session, lo.id);
    if (!result.ok) {
      setProblem(result.reason);
      return;
    }
    field.setSafe(result.safe);
    field.setSession(result.session);
    setProblem(null);
    setMessage("Loaded \"" + lo.name + "\".");
  }

  function startEdit(lo: SavedLoadout) {
    setSaving(null);
    setProblem(null);
    setMessage(null);
    setConfirmDelete(null);
    setEditingId(lo.id);
    setEditForm(formFrom({ name: lo.name, opticKind: lo.opticKind === "open" ? "open" : "scoped", scopeId: lo.scopeId ?? "", scopeName: lo.scopeName ?? "", sightHeightIn: lo.sightHeightIn, zeroYd: lo.zeroYd, turretUnit: lo.turretUnit, clickSize: lo.clickSize, notes: lo.notes ?? "" }, settings.distUnit));
  }

  function commitEdit() {
    if (!editingId || !editForm) return;
    const result = editLoadout(safe, editingId, draftFrom(editForm, settings.distUnit));
    if (!result.ok) {
      setProblem(result.reason);
      return;
    }
    field.setSafe(result.safe);
    // The active loadout's setup changed: load it again so the card matches what is saved.
    if (activeLoadout?.id === editingId) {
      const again = applyLoadout(result.safe, session, editingId);
      if (again.ok) {
        field.setSafe(again.safe);
        field.setSession(again.session);
      }
    }
    setEditingId(null);
    setEditForm(null);
    setMessage("Updated \"" + result.loadout.name + "\".");
  }

  function remove(lo: SavedLoadout) {
    // Field lock (Firearm and zero) also blocks deleting loadouts, even if Confirm delete was already open.
    if (locked) {
      setConfirmDelete(null);
      return;
    }
    field.setSafe((prev) => deleteLoadout(prev, lo.id));
    if (session.activeLoadoutId === lo.id) field.setSession({ activeLoadoutId: null });
    setConfirmDelete(null);
    if (editingId === lo.id) {
      setEditingId(null);
      setEditForm(null);
    }
    setMessage("Deleted \"" + lo.name + "\".");
  }

  return (
    <section className="card" aria-labelledby="loadouts-heading">
      <h2 id="loadouts-heading">Loadouts</h2>
      <p className="hint">Save a firearm, ammo, scope, and sight setup together, then load it again in one tap.</p>
      {activeLoadout ? <p className="loadout-chip" role="status">Loaded: {loadoutLabel(activeLoadout)}</p> : null}

      {saving ? (
        <div className="loadout-edit">
          <h3>Save current setup</h3>
          <p className="hint">{gun?.name} · {load?.name}</p>
          <LoadoutForm form={saving} setForm={setSaving} idPrefix="New loadout" />
          <div className="split">
            <button type="button" className="primary" onClick={commitSave}>Save loadout</button>
            <button type="button" className="ghost" onClick={() => { setSaving(null); setProblem(null); }}>Cancel</button>
          </div>
        </div>
      ) : (
        <button type="button" className="primary reset" onClick={startSave} disabled={locked}>
          Save current setup as a loadout
        </button>
      )}
      {!saving && !canSave ? <p className="hint">{!gun || !load ? "Pick a firearm and ammo on Rig > Firearm first to save a loadout." : "The current firearm and ammo can't be saved as a loadout until the safety notice is resolved."}</p> : null}
      {locked ? <p className="hint">Firearm and zero are locked (More &gt; Field lock). Unlock to load, save, edit, or delete loadouts.</p> : null}
      {problem ? <p className="banner error" role="alert">{problem}</p> : null}
      {message ? <p className="banner info" role="status">{message}</p> : null}

      {safe.loadouts.length === 0 ? <p className="hint">No saved loadouts yet.</p> : null}
      <ul className="loadout-list">
        {safe.loadouts.map((lo) => {
          const g = guns.find((x) => x.id === lo.gunId);
          const l = loads.find((x) => x.id === lo.loadId);
          const check = checkLoadoutPair(safe, lo.gunId, lo.loadId);
          const isActive = activeLoadout?.id === lo.id;
          return (
            <li key={lo.id} className={isActive ? "loadout-item active" : "loadout-item"}>
              <div className="loadout-head">
                <strong>{lo.name}</strong>
                {isActive ? <span className="loadout-tag">Loaded</span> : null}
              </div>
              {lo.opticKind === "open" ? <p className="loadout-scope">Optic: Open sights</p> : lo.scopeName ? <p className="loadout-scope">Scope: {lo.scopeName}</p> : null}
              <p className="hint">{g ? g.name : "Firearm no longer available"} · {l ? l.name : "Ammo no longer available"}</p>
              <p className="hint">
                Sight {lo.sightHeightIn} in · zero {toDisplayDist(lo.zeroYd, settings.distUnit)} {distLabel(settings.distUnit)} · {lo.clickSize} {lo.turretUnit} per click
              </p>
              {lo.notes ? <p className="hint">{lo.notes}</p> : null}
              {!check.ok ? <p className="hint loadout-problem">{check.reason}</p> : null}
              {editingId === lo.id && editForm ? (
                <div className="loadout-edit">
                  <LoadoutForm form={editForm} setForm={setEditForm} idPrefix="Edit loadout" />
                  <div className="split">
                    <button type="button" className="primary" onClick={commitEdit} disabled={locked}>Save changes</button>
                    <button type="button" className="ghost" onClick={() => { setEditingId(null); setEditForm(null); }}>Cancel</button>
                  </div>
                </div>
              ) : (
                <div className="loadout-actions">
                  <button type="button" className="primary" onClick={() => loadOne(lo)} disabled={locked || !check.ok}>Load</button>
                  <button type="button" className="ghost" onClick={() => startEdit(lo)} disabled={locked}>Edit</button>
                  {confirmDelete === lo.id ? (
                    <button type="button" className="danger" onClick={() => remove(lo)} disabled={locked}>Confirm delete</button>
                  ) : (
                    <button type="button" className="ghost" onClick={() => setConfirmDelete(lo.id)} disabled={locked}>Delete</button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Subtle line naming the loaded loadout and scope, shown on Rig, Hold, and Card. */
export function LoadoutChip() {
  const { activeLoadout } = useField();
  if (!activeLoadout) return null;
  return <p className="loadout-chip" role="note">Loadout: {loadoutLabel(activeLoadout)}</p>;
}

