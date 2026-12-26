import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme, type ThemePreference } from "../lib/theme";

const OPTIONS: { id: ThemePreference; label: string; icon: typeof Sun }[] = [
  { id: "light", label: "Light", icon: Sun },
  { id: "auto", label: "Auto", icon: Monitor },
  { id: "dark", label: "Dark", icon: Moon },
];

/** Compact 3-way segmented control for desktop header & settings */
export function ThemeSwitcher({ showLabels = false }: { showLabels?: boolean }) {
  const { preference, setPreference } = useTheme();

  return (
    <div
      role="radiogroup"
      aria-label="Color theme"
      className="inline-flex items-center rounded-lg border border-edge bg-surface-subtle p-0.5"
    >
      {OPTIONS.map(({ id, label, icon: Icon }) => {
        const active = preference === id;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={`${label} theme`}
            title={`${label} theme`}
            onClick={() => setPreference(id)}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition cursor-pointer ${
              active
                ? "bg-surface text-primary shadow-xs"
                : "text-muted hover:text-primary"
            } ${showLabels ? "flex-1 py-1.5" : "h-7 w-7 px-0"}`}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" />
            {showLabels && <span>{label}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Single-tap cycle button for narrow mobile headers */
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
      className="flex h-9 w-9 items-center justify-center rounded-lg border border-edge bg-surface text-secondary hover:bg-surface-hover hover:text-primary transition-colors cursor-pointer"
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}
