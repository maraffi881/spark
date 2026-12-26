import { FlaskConical, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api";
import type { AppMode, StationSettings } from "../types";
import { Modal } from "./Modal";
import { ThemeSwitcher } from "./ThemeSwitcher";

export function SettingsModal({
  open,
  mode,
  station,
  resettingPlayground,
  onEnterPlayground,
  onResetPlayground,
  onClose,
  onSaved,
}: {
  open: boolean;
  mode: AppMode;
  station: StationSettings | null;
  resettingPlayground: boolean;
  onEnterPlayground: () => void;
  onResetPlayground: () => Promise<void>;
  onClose: () => void;
  onSaved: (next: StationSettings) => void;
}) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [numBays, setNumBays] = useState("6");
  const [fx, setFx] = useState("129");
  const [tariff, setTariff] = useState("24.5");
  const [chargeRate, setChargeRate] = useState("40");
  const [cafeRent, setCafeRent] = useState("500");
  const [mechRent, setMechRent] = useState("600");
  const [showerRent, setShowerRent] = useState("350");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const isPlayground = mode === "playground";

  useEffect(() => {
    if (!open || !station) return;
    setName(station.station_name);
    setCode(station.station_code);
    setNumBays(String(station.num_bays));
    setFx(String(station.kes_per_usd));
    setTariff(String(station.kplc_tariff_kes_per_kwh));
    setChargeRate(String(station.default_charge_rate_kes_per_kwh));
    setCafeRent(String(station.default_cafe_rent_kes));
    setMechRent(String(station.default_mechanic_rent_kes));
    setShowerRent(String(station.default_shower_rent_kes));
    setError(null);
    setNotice(null);
  }, [open, station]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await api.updateSettings({
        station_name: name.trim(),
        station_code: code.trim(),
        num_bays: Number(numBays),
        kes_per_usd: Number(fx),
        kplc_tariff_kes_per_kwh: Number(tariff),
        default_charge_rate_kes_per_kwh: Number(chargeRate),
        default_cafe_rent_kes: Number(cafeRent),
        default_mechanic_rent_kes: Number(mechRent),
        default_shower_rent_kes: Number(showerRent),
      });
      onSaved(updated);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  }

  async function handleResetPlayground() {
    setError(null);
    setNotice(null);
    try {
      await onResetPlayground();
      setNotice("Playground reset to a fresh 35-day sample dataset.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reset playground data");
    }
  }

  const inputCls =
    "themed-input mt-1 w-full rounded-lg px-3 py-2 text-sm tabular-nums";

  return (
    <Modal
      open={open}
      title={isPlayground ? "Station Parameters (Playground)" : "Station Parameters"}
      subtitle={
        isPlayground
          ? "Changes saved here apply only to the isolated Playground sandbox."
          : "Used for appearance, bay layout, quick-fill pricing, and investor USD / energy margin math."
      }
      onClose={onClose}
    >
      <form onSubmit={handleSave} className="space-y-4">
        {error && (
          <div role="alert" className="accent-rose-soft rounded-lg border px-3 py-2 text-xs">
            {error}
          </div>
        )}
        {notice && (
          <div role="status" className="accent-emerald-soft rounded-lg border px-3 py-2 text-xs">
            {notice}
          </div>
        )}

        {/* Appearance selector */}
        <div className="rounded-xl border border-edge bg-surface-subtle/60 p-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-primary">Appearance</p>
              <p className="text-[11px] text-muted">Auto follows your device&apos;s day/night setting.</p>
            </div>
            <div className="w-full sm:w-auto min-w-[210px]">
              <ThemeSwitcher showLabels />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="block sm:col-span-2 text-xs text-secondary">
            Station Name
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="block text-xs text-secondary">
            Station Code
            <input
              type="text"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className={inputCls}
            />
          </label>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <label className="block text-xs text-secondary">
            Charger Bays
            <input
              type="number"
              min={1}
              max={50}
              required
              value={numBays}
              onChange={(e) => setNumBays(e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="block text-xs text-secondary">
            FX (KES / USD)
            <input
              type="number"
              step="0.1"
              min={1}
              required
              value={fx}
              onChange={(e) => setFx(e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="block text-xs text-secondary">
            KPLC Tariff
            <input
              type="number"
              step="0.1"
              min={0}
              required
              value={tariff}
              onChange={(e) => setTariff(e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="block text-xs text-secondary">
            Charge Rate / kWh
            <input
              type="number"
              step="0.5"
              min={0}
              required
              value={chargeRate}
              onChange={(e) => setChargeRate(e.target.value)}
              className={inputCls}
            />
          </label>
        </div>

        <div className="border-t border-edge pt-3">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted mb-2">
            Default Daily Tenant Rents (KES)
          </p>
          <div className="grid grid-cols-3 gap-3">
            <label className="block text-xs text-secondary">
              Café
              <input
                type="number"
                min={0}
                value={cafeRent}
                onChange={(e) => setCafeRent(e.target.value)}
                className={inputCls}
              />
            </label>
            <label className="block text-xs text-secondary">
              Mechanic
              <input
                type="number"
                min={0}
                value={mechRent}
                onChange={(e) => setMechRent(e.target.value)}
                className={inputCls}
              />
            </label>
            <label className="block text-xs text-secondary">
              Shower
              <input
                type="number"
                min={0}
                value={showerRent}
                onChange={(e) => setShowerRent(e.target.value)}
                className={inputCls}
              />
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-edge pt-4">
          {isPlayground ? (
            <button
              type="button"
              disabled={resettingPlayground}
              onClick={() => void handleResetPlayground()}
              className="accent-violet-soft inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium hover:brightness-95 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className={`h-3.5 w-3.5 ${resettingPlayground ? "animate-spin" : ""}`} />
              {resettingPlayground ? "Resetting..." : "Reset Playground Data"}
            </button>
          ) : (
            <button
              type="button"
              onClick={onEnterPlayground}
              className="accent-violet-soft inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium hover:brightness-95 cursor-pointer"
            >
              <FlaskConical className="h-3.5 w-3.5" />
              Try Playground (Sample Data)
            </button>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-3.5 py-2 text-xs font-medium text-muted hover:bg-surface-hover hover:text-primary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save Settings"}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
