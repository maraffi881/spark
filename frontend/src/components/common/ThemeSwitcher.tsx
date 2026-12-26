import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme, type ThemePreference } from "../../context/ThemeContext";

const OPTIONS: { id: ThemePreference; label: string; icon: typeof Sun }[] = [
  { id: "light", label: "Light", icon: Sun },
  { id: "auto", label: "Auto", icon: Monitor },
  { id: "dark", label: "Dark", icon: Moon },
];

/** Compact 3-way segmented control (Light / Auto / Dark) for desktop header & login screen */
export function ThemeSwitcher({ showLabels = false }: { showLabels?: boolean }) {
  const { preference, resolved, setPreference } = useTheme();

  return (
    <div
      role="radiogroup"
      aria-label="Color theme"
      className="inline-flex items-center rounded-lg border border-edge bg-surface-subtle p-0.5"
    >
      {OPTIONS.map(({ id, label, icon: Icon }) => {
        const active = preference === id;
        const tooltip =
          id === "auto" ? `Auto theme (device: ${resolved})` : `${label} theme`;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={`${label} theme`}
            title={tooltip}
            onClick={() => setPreference(id)}
            className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md text-xs font-medium transition ${
              active
                ? "bg-surface text-primary shadow-xs ring-1 ring-edge/80"
                : "text-muted hover:text-primary"
            } ${showLabels ? "px-2.5 py-1" : "h-7 w-7 px-0"}`}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {showLabels && <span>{label}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Single-tap cycle button for narrow mobile headers & Scout PWA */
export function ThemeCycleButton() {
  const { preference, resolved, cyclePreference } = useTheme();
  const Icon = preference === "auto" ? Monitor : resolved === "dark" ? Moon : Sun;
  const label =
    preference === "auto"
      ? `Theme: Auto (${resolved}) — tap to change`
      : `Theme: ${preference} — tap to change`;

  return (
    <button
      type="button"
      onClick={cyclePreference}
      aria-label={label}
      title={label}
      className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-edge bg-surface text-secondary transition hover:bg-surface-hover hover:text-primary"
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}
