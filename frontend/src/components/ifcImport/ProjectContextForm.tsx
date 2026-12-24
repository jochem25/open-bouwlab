import type { ReactNode } from "react";

import type { IfcProjectForm, VloerKeuze } from "../../lib/ifcProjectContext";

interface Props {
  value: IfcProjectForm;
  errors: string[];
  busy: boolean;
  onChange: (value: IfcProjectForm) => void;
}

const FIELD =
  "w-full rounded-md border-[1.5px] border-[var(--oaec-border)] bg-[var(--oaec-bg-input)] px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none disabled:opacity-50";

const NUMBERS: { key: keyof IfcProjectForm; label: string }[] = [
  { key: "maaiveld_tov_peil_m", label: "Maaiveld t.o.v. peil (m, eronder is min)" },
  { key: "true_north_deg", label: "Noorden (graden rechtsom vanaf model-Y)" },
  { key: "rc_vloer", label: "Rc vloer (m²K/W)" },
  { key: "rc_gevel", label: "Rc gevel (m²K/W)" },
  { key: "rc_dak", label: "Rc dak (m²K/W)" },
  { key: "u_w_raam", label: "U ramen, U_w (W/m²K)" },
  { key: "ggl_raam", label: "ggl ramen (0 tot 1)" },
  { key: "u_deur", label: "U deuren (W/m²K)" },
];

/** Projectwaarden die met de analyse meegaan; alles optioneel. */
export function ProjectContextForm({ value, errors, busy, onChange }: Props) {
  const field = (label: string, control: ReactNode) => (
    <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-secondary" key={label}>
      {label}
      {control}
    </label>
  );
  return (
    <details className="mt-3" data-testid="ifc-project-context" open={errors.length > 0 || undefined}>
      <summary className="cursor-pointer text-sm text-on-surface-secondary">
        Projectwaarden (maaiveld, noorden, Rc, U, zones)
      </summary>
      <p className="mt-2 text-xs text-on-surface-muted">
        Leeg laten = uit het model. Het maaiveld geldt voor beide uitkomsten; Rc, U, ggl en zones
        alleen voor de BENG-schil. Vul in voordat je het bestand kiest.
      </p>
      <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {NUMBERS.map(({ key, label }) =>
          field(
            label,
            <input
              type="text"
              inputMode="decimal"
              className={FIELD}
              data-testid={`ifc-ctx-${key}`}
              value={value[key]}
              disabled={busy}
              onChange={(e) => onChange({ ...value, [key]: e.target.value })}
            />,
          ),
        )}
        {field(
          "Vloer op maaiveldhoogte grenst aan",
          <select
            className={FIELD}
            data-testid="ifc-ctx-vloer_op_maaiveld"
            value={value.vloer_op_maaiveld}
            disabled={busy}
            onChange={(e) =>
              onChange({ ...value, vloer_op_maaiveld: e.target.value as VloerKeuze })
            }
          >
            <option value="">Niet gekozen</option>
            <option value="grond">Grond</option>
            <option value="buitenlucht">Buitenlucht</option>
          </select>,
        )}
      </div>
      <div className="mt-3">
        {field(
          "Rekenzones, een per regel: naam = ruimte; ruimte (of naam = * voor de rest)",
          <textarea
            className={FIELD}
            rows={2}
            data-testid="ifc-ctx-rekenzones"
            value={value.rekenzones}
            disabled={busy}
            onChange={(e) => onChange({ ...value, rekenzones: e.target.value })}
          />,
        )}
      </div>
      {errors.length > 0 && (
        <ul role="alert" className="mt-2 list-disc pl-5 text-sm text-red-400">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
    </details>
  );
}
