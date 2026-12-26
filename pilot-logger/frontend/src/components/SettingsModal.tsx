import { useEffect, useState } from "react";
import { api } from "../api";
import type { StationSettings } from "../types";
import { Modal } from "./Modal";

export function SettingsModal({
  open,
  station,
  onClose,
  onSaved,
}: {
  open: boolean;
  station: StationSettings | null;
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
  const [seeding, setSeeding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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

  async function handleSeedDemo() {
    setSeeding(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.seedDemo(false);
      if (res.seeded) {
        setNotice(`Seeded ${res.sessions_created ?? 0} demo pilot sessions across 35 days.`);
        if (station) onSaved({ ...station });
      } else {
        setNotice(res.reason ?? "Database already contains data.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to seed demo data");
    } finally {
      setSeeding(false);
    }
  }

  const inputCls =
    "mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none";

  return (
    <Modal
      open={open}
      title="Station Parameters"
      subtitle="Used for bay layout, quick-fill pricing, and investor USD / energy margin math."
      onClose={onClose}
    >
      <form onSubmit={handleSave} className="space-y-4">
        {error && (
          <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {error}
          </div>
        )}
        {notice && (
          <div role="status" className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
            {notice}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="block sm:col-span-2 text-xs text-slate-300">
            Station Name
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="block text-xs text-slate-300">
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
          <label className="block text-xs text-slate-300">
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
          <label className="block text-xs text-slate-300">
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
          <label className="block text-xs text-slate-300">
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
          <label className="block text-xs text-slate-300">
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

        <div className="border-t border-slate-800 pt-3">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-2">
            Default Daily Tenant Rents (KES)
          </p>
          <div className="grid grid-cols-3 gap-3">
            <label className="block text-xs text-slate-300">
              Café
              <input
                type="number"
                min={0}
                value={cafeRent}
                onChange={(e) => setCafeRent(e.target.value)}
                className={inputCls}
              />
            </label>
            <label className="block text-xs text-slate-300">
              Mechanic
              <input
                type="number"
                min={0}
                value={mechRent}
                onChange={(e) => setMechRent(e.target.value)}
                className={inputCls}
              />
            </label>
            <label className="block text-xs text-slate-300">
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

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-4">
          <button
            type="button"
            disabled={seeding}
            onClick={handleSeedDemo}
            className="rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer disabled:opacity-50"
          >
            {seeding ? "Seeding..." : "Load Demo Data (if empty)"}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-3.5 py-2 text-xs font-medium text-slate-400 hover:bg-slate-800 hover:text-slate-100 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save Settings"}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
