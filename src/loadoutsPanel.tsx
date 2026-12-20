import { useEffect, useState, type ReactNode } from "react";
import { LIMITS } from "./limits";
import { selectGun, useField } from "./model";
import { InputRow } from "./components/Clear";
import { distLabel, displayDist, parseDist } from "./units";
import { libraryGuns, libraryLoads } from "./ballistics/catalog";
import {
  applyLoadout,
  checkLoadoutPair,
  deleteLoadout,
  deletedRigClearsSelection,
  editLoadout,
  gunPlatform,
  loadoutLabel,
  matchesSavedLoadout,
  nextDefaultRigName,
  rigDiffsFromPrimary,
  rigNameIncludesGun,
  rigOpticText,
  rigZeroText,
  safeRigChoices,
  saveCurrentAsLoadout,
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

/** Subtle tag beside the title of a firearm's first saved rig (#1) when that firearm has more than one saved rig. */
export function PrimaryRigTag({ diffs }: { diffs: { isPrimary: boolean; hasPeers: boolean } }) {
  if (!diffs.hasPeers || !diffs.isPrimary) return null;
  return <span className="rig-primary-tag">Primary</span>;
}

/** Renders one rig detail; bold with emphasis when it differs from the firearm's primary rig (#1). */
export function RigPiece({ differs, children }: { differs: boolean; children: ReactNode }) {
  return differs ? <strong className="rig-diff">{children}</strong> : <>{children}</>;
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

let pendingFocusRigId: string | null = null;
let pendingOpenSwitchRig = false;

/** Asks Rig > My Safe to scroll to and highlight one saved rig the next time it opens. */
export function requestSavedRigFocus(id: string) {
  pendingFocusRigId = id;
}

function takeSavedRigFocus(): string | null {
  const id = pendingFocusRigId;
  pendingFocusRigId = null;
  return id;
}

/** Asks ActiveSavedRigCard on Rig > Firearm to open SwitchRigPicker directly (e.g. from Hold's Switch rig button). */
export function requestSwitchRigOpen() {
  pendingOpenSwitchRig = true;
}

function takeSwitchRigOpen(): boolean {
  const open = pendingOpenSwitchRig;
  pendingOpenSwitchRig = false;
  return open;
}

export function savedRigDomId(id: string): string {
  return "saved-rig-" + id.replace(/[^A-Za-z0-9_-]/g, "_");
}

/**
 * Read-only summary of the loaded saved rig on Rig > Firearm. Saved rigs are edited only in My Safe, so this card
 * replaces the editable firearm / ammo / optic inputs while a saved rig is active.
 */
export function ActiveSavedRigCard({ notices }: { notices?: ReactNode }) {
  const field = useField();
  const { safe, settings } = field;
  const lo = field.activeLoadout;
  const [switching, setSwitching] = useState(() => takeSwitchRigOpen());
  useEffect(() => {
    if (takeSwitchRigOpen()) setSwitching(true);
  }, [lo?.id]);
  if (!lo) return null;
  const locked = settings.lockFirearm;
  const gun = libraryGuns(safe).find((g) => g.id === lo.gunId);
  const load = libraryLoads(safe).find((l) => l.id === lo.loadId);
  const open = lo.opticKind === "open";
  const zeroShown = Math.round(displayDist(lo.zeroYd, settings.distUnit) * 10) / 10;
  const sightShown = Math.round(lo.sightHeightIn * 100) / 100;

  const editInSafe = () => {
    requestSavedRigFocus(lo.id);
    field.setSession({ tab: "rig", rigView: "safe" });
  };
  const switchRig = () => {
    if (locked) return;
    setSwitching(true);
  };
  if (switching && !locked) return <SwitchRigPicker currentId={lo.id} onDone={() => setSwitching(false)} />;
  const tryManual = () => {
    if (locked) return;
    // Keep the firearm, ammo, and note values; only stop treating this as the saved rig.
    field.setSession({ activeLoadoutId: null });
  };

  return (
    <section className="card active-saved-rig" aria-labelledby="active-saved-rig-heading">
      <p className="active-saved-rig-kicker">Loaded from My Safe</p>
      <h2 id="active-saved-rig-heading">{lo.name}</h2>
      <dl className="facts">
        <div>
          <dt>Firearm</dt>
          <dd>{gun ? gun.name : "Missing firearm"}</dd>
        </div>
        <div>
          <dt>Ammo</dt>
          <dd>{load ? load.name : "Missing ammo"}</dd>
        </div>
        <div>
          <dt>Optic</dt>
          <dd>{open ? "Open sights (holdover only)" : (lo.scopeName || "Scope") + " · " + lo.clickSize + " " + lo.turretUnit + " per click"}</dd>
        </div>
        <div>
          <dt>Sight height</dt>
          <dd>{sightShown} in</dd>
        </div>
        <div>
          <dt>Zero</dt>
          <dd>{zeroShown} {distLabel(settings.distUnit)}</dd>
        </div>
        {lo.notes ? (
          <div>
            <dt>Notes</dt>
            <dd>{lo.notes}</dd>
          </div>
        ) : null}
      </dl>
      {notices}
      <div className="active-saved-rig-next" role="group" aria-label="Next steps">
        <button type="button" className="primary active-saved-rig-go" onClick={() => field.setSession({ tab: "hold" })}>
          Go to Hold
        </button>
        <div className="active-saved-rig-next-row">
          {settings.appMode === "hunting" ? null : (
            <button type="button" className="ghost" onClick={() => field.setSession({ tab: "rig", rigView: "sight" })}>
              Sight-in
            </button>
          )}
          {settings.appMode === "hunting" ? (
            <button type="button" className="ghost" onClick={() => field.setSession({ tab: "game" })}>
              Game
            </button>
          ) : null}
          <button type="button" className="ghost" onClick={() => field.setSession({ tab: "card", tool: "table" })}>
            DOPE Card
          </button>
        </div>
      </div>
      <p className="hint">Saved rigs are edited only in My Safe. To test a variation without changing this saved rig, use Adjust for this session.</p>
      <div className="split active-saved-rig-actions">
        <button type="button" className="ghost" onClick={switchRig} disabled={locked}>
          Switch rig
        </button>
        <button type="button" className="ghost" onClick={editInSafe}>
          Edit in My Safe
        </button>
        <button type="button" className="ghost" onClick={tryManual} disabled={locked}>
          Adjust for this session
        </button>
      </div>
      {locked ? <p className="hint" role="note">Field lock is on. Unlock to switch rigs or adjust for this session.</p> : null}
    </section>
  );
}

/**
 * Switch rig: pick another saved rig from My Safe, or build a new rig from scratch in the full firearm catalog.
 * Picking a saved rig loads it as the Active Saved Rig. Build a new rig clears the active saved rig, firearm, ammo,
 * and the working optic (saved rigs in My Safe, saved muzzle velocity, and plain notes stay) and opens
 * Rig > Firearm on Full Firearm Library. Tapping a saved rig loads it and closes the picker in one tap.
 * Cancel returns to the loaded rig unchanged.
 */
export function SwitchRigPicker({ currentId, onDone }: { currentId: string; onDone: () => void }) {
  const field = useField();
  const { safe, session, settings } = field;
  const [notice, setNotice] = useState<string | null>(null);
  const locked = settings.lockFirearm;
  const validRigs = safe.loadouts.filter((r) => checkLoadoutPair(safe, r.gunId, r.loadId).ok);

  const loadRig = (r: SavedLoadout) => {
    if (locked) return;
    if (r.id === currentId) {
      onDone();
      return;
    }
    const res = applyLoadout(safe, session, r.id);
    if (!res.ok) {
      setNotice(res.reason);
      return;
    }
    field.setSafe(res.safe);
    field.setSession({ ...res.session, tab: "rig", rigView: "setup", gunSearch: "", loadSearch: "" });
    // One tap loads the rig and closes the picker.
    onDone();
  };
  const buildNew = () => {
    if (locked) return;
    // Fresh start: drop the active saved rig, firearm, ammo, filters, and the working optic of the firearm in use.
    field.clearAll();
    field.setSettings({ firearmList: "library" });
    field.setSession({ tab: "rig", rigView: "setup" });
    onDone();
  };

  return (
    <section className="card switch-rig-picker" aria-labelledby="switch-rig-heading">
      <h2 id="switch-rig-heading">Switch rig</h2>
      <button type="button" className="primary switch-rig-new" disabled={locked} onClick={buildNew}>
        Build a new rig
      </button>
      <p className="hint">Starts blank on Rig &gt; Firearm with the full firearm catalog. Your saved rigs stay in My Safe.</p>
      <p className="safe-rig-picker-head">Or load a saved rig from My Safe</p>
      {validRigs.length === 0 ? (
        <p className="hint">No saved rigs in My Safe.</p>
      ) : (
        <div className="safe-rig-options">
          {validRigs.map((r) => {
            const gun = libraryGuns(safe).find((g) => g.id === r.gunId);
            const load = libraryLoads(safe).find((l) => l.id === r.loadId);
            const diffs = rigDiffsFromPrimary(r, validRigs);
            const current = r.id === currentId;
            return (
              <button
                key={r.id}
                type="button"
                className={current ? "safe-rig-option current" : "safe-rig-option"}
                aria-pressed={current}
                disabled={locked}
                onClick={() => loadRig(r)}
              >
                <span className="safe-rig-title">
                  {r.name}
                  {current ? <span className="pill">Current</span> : null}
                  <PrimaryRigTag diffs={diffs} />
                </span>
                {gun && !rigNameIncludesGun(r.name, gun.name) ? <span className="safe-rig-detail">{(gun.custom ? "Custom · " : "") + gun.name}</span> : null}
                {load ? (
                  <span className="safe-rig-detail">
                    <RigPiece differs={diffs.ammoDiffers}>Ammo: {load.name}</RigPiece>
                  </span>
                ) : null}
                <span className="safe-rig-detail">
                  <RigPiece differs={diffs.opticDiffers}>{rigOpticText(r)}</RigPiece> ·{" "}
                  <RigPiece differs={diffs.zeroDiffers}>{rigZeroText(r.zeroYd, settings.distUnit)}</RigPiece>
                </span>
              </button>
            );
          })}
        </div>
      )}
      <button type="button" className="ghost switch-rig-keep" onClick={onDone}>
        Cancel
      </button>
      {notice ? <p className="rule std" role="alert">{notice}</p> : null}
    </section>
  );
}

/**
 * Rig > Firearm with My Safe chosen: lists every matching saved rig as its own option (rig name, firearm, ammo,
 * optic, and zero) so near matches can be told apart, then owned firearms that have no saved rig yet.
 * Picking a saved rig loads the whole rig: firearm, ammo, optic, sight height, zero, turret unit, and click size.
 */
export function SafeRigPicker() {
  const field = useField();
  const { safe, session, settings } = field;
  const [notice, setNotice] = useState<string | null>(null);
  const locked = settings.lockFirearm;
  const validRigs = safe.loadouts.filter((lo) => checkLoadoutPair(safe, lo.gunId, lo.loadId).ok);
  const { rigs, firearmOnly } = safeRigChoices(safe, {
    caliber: safe.caliber ?? "",
    maker: session.makerFilter,
    gunSearch: session.gunSearch,
    loadSearch: session.loadSearch,
  });
  const filtered = !!(session.gunSearch.trim() || session.loadSearch.trim() || session.makerFilter !== "All" || safe.caliber);

  const loadRig = (lo: SavedLoadout) => {
    if (locked) return;
    const res = applyLoadout(safe, session, lo.id);
    if (!res.ok) {
      setNotice(res.reason);
      return;
    }
    field.setSafe(res.safe);
    field.setSession({ ...res.session, gunSearch: "", loadSearch: "" });
    setNotice(null);
  };
  const pickFirearmOnly = (gunId: string) => {
    if (locked) return;
    selectGun(field, gunId);
    field.setSession({ gunSearch: "", activeLoadoutId: null });
    setNotice(null);
  };

  return (
    <div className="safe-rig-picker" role="group" aria-label="Saved rigs and firearms in My Safe">
      <p className="safe-rig-picker-head">Saved rigs in My Safe</p>
      {rigs.length === 0 ? (
        <p className="hint">{filtered ? "No saved rigs match these filters." : "No saved rigs in My Safe yet."}</p>
      ) : (
        <div className="safe-rig-options">
          {rigs.map(({ lo, gun, load }) => {
            // Compare against all of this firearm's valid saved rigs, not just the ones left by the filters.
            const diffs = rigDiffsFromPrimary(lo, validRigs);
            return (
              <button key={lo.id} type="button" className="safe-rig-option" disabled={locked} onClick={() => loadRig(lo)}>
                <span className="safe-rig-title">
                  {lo.name}
                  <PrimaryRigTag diffs={diffs} />
                </span>
                {rigNameIncludesGun(lo.name, gun.name) ? null : <span className="safe-rig-detail">{(gun.custom ? "Custom · " : "") + gun.name}</span>}
                <span className="safe-rig-detail">
                  <RigPiece differs={diffs.ammoDiffers}>Ammo: {load.name}</RigPiece>
                </span>
                <span className="safe-rig-detail">
                  <RigPiece differs={diffs.opticDiffers}>{rigOpticText(lo)}</RigPiece> ·{" "}
                  <RigPiece differs={diffs.zeroDiffers}>{rigZeroText(lo.zeroYd, settings.distUnit)}</RigPiece>
                </span>
              </button>
            );
          })}
        </div>
      )}
      {firearmOnly.length > 0 ? (
        <>
          <p className="safe-rig-picker-head">Firearms without a saved rig</p>
          <div className="safe-rig-options">
            {firearmOnly.map((g) => {
              const current = session.gunId === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  className={current ? "safe-rig-option firearm-only current" : "safe-rig-option firearm-only"}
                  aria-pressed={current}
                  disabled={locked}
                  onClick={() => pickFirearmOnly(g.id)}
                >
                  <span className="safe-rig-title">{(g.custom ? "Custom · " : "") + g.name}</span>
                  <span className="safe-rig-detail">Firearm only - no saved rig yet</span>
                </button>
              );
            })}
          </div>
        </>
      ) : null}
      {rigs.length === 0 && firearmOnly.length === 0 && safe.loadouts.length === 0 && safe.ownedIds.length === 0 && !filtered ? (
        <p className="hint">Check off firearms you own in My Safe, or switch to Full Firearm Library.</p>
      ) : null}
      {session.gunId && !field.activeLoadout ? (
        <InputRow label="firearm" show disabled={locked} onClear={() => selectGun(field, "")}>
          <p className="hint safe-rig-current">Selected firearm: {field.gun ? field.gun.name : ""}</p>
        </InputRow>
      ) : null}
      {locked ? <p className="hint" role="note">Field lock is on. Unlock to load a saved rig or firearm.</p> : null}
      {notice ? <p className="rule std" role="alert">{notice}</p> : null}
    </div>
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
  // Blank name on save becomes "<Firearm base name> #<N>" (never the scope name).
  const defaultName = gun ? nextDefaultRigName(safe, gun) : "";

  useEffect(() => {
    setBanner(null);
  }, [session.gunId, session.loadId]);

  if (!gun || !load) return null;

  // A loaded saved rig is already in My Safe: no save option here (edit it in My Safe instead).
  if (field.activeLoadout) return null;

  // Manual setup that is identical to a saved rig: nothing new to save until something changes.
  const matched = matchesSavedLoadout(safe, gun, load, note);
  if (matched) {
    return (
      <p className="hint save-match-note" role="status">
        Matches saved rig: {matched.name} in My Safe. Change ammo, optic, or zero to save a new setup.
      </p>
    );
  }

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
      // Blank turret unit saves the unit shown in the selector (the firearm's catalog unit).
      turretUnit: note?.turretUnit === "MIL" ? "MIL" : note?.turretUnit === "MOA" ? "MOA" : gun.unit,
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
    <div className="save-to-safe-box save-to-safe-new">
      <h3 className="section-head">Save to My Safe</h3>
      <p className="hint">
        This setup is not in My Safe yet. Save this firearm, ammo, and optic setup to My Safe for 1-tap loading. You can save multiple setups for the same firearm.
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
  const [focusId, setFocusId] = useState<string | null>(null);

  useEffect(() => {
    const id = takeSavedRigFocus();
    if (!id) return;
    setFocusId(id);
    const el = typeof document !== "undefined" ? document.getElementById(savedRigDomId(id)) : null;
    el?.scrollIntoView?.({ block: "center" });
  }, []);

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
    // Go straight to Hold instead of leaving the user on the My Safe management screen.
    field.setSession({ ...res.session, tab: "hold" });
  };

  function remove(lo: SavedLoadout) {
    if (locked) {
      return;
    }
    field.setSafe(deleteLoadout(safe, lo.id));
    if (deletedRigClearsSelection(session, lo)) {
      // Deleting the rig in use also clears it from Rig > Firearm, so no extra "Clear all selections" is needed.
      field.setSession({ gunId: "", loadId: "", activeLoadoutId: null });
    } else if (session.activeLoadoutId === lo.id) {
      field.setSession({ activeLoadoutId: null });
    }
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
                const zeroShown = Math.round(displayDist(lo.zeroYd, settings.distUnit) * 10) / 10;
                const diffs = rigDiffsFromPrimary(lo, safe.loadouts);
                const opticText = lo.opticKind === "open" ? "Open sights" : lo.scopeName ? lo.scopeName : "";
                return (
                  <li key={lo.id} id={savedRigDomId(lo.id)} className={(isActive ? "loadout-card active" : "loadout-card") + (focusId === lo.id ? " focus-rig" : "")}>
                    <div className="loadout-head">
                      <strong>{lo.name}</strong>
                      <PrimaryRigTag diffs={diffs} />
                      {isActive ? <span className="pill">Active</span> : null}
                    </div>
                    <p className="loadout-meta">
                      {gun ? gun.name : "Missing firearm"} ·{" "}
                      <RigPiece differs={diffs.ammoDiffers}>{load ? load.name : "Missing ammo"}</RigPiece>
                    </p>
                    <p className="loadout-specs">
                      {opticText ? (
                        <>
                          <RigPiece differs={diffs.opticDiffers}>{opticText}</RigPiece>
                          {" · "}
                        </>
                      ) : null}
                      Sight {lo.sightHeightIn} in ·{" "}
                      <RigPiece differs={diffs.zeroDiffers}>
                        Zero {zeroShown} {distLabel(settings.distUnit)}
                      </RigPiece>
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
