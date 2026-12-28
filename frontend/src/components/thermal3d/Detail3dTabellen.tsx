/** Invoertabellen van het 3D-detail: omgevingen, blokken, randen, vlak- en lijnvormige delen. */
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";

import { getMaterialById, MATERIAL_CATEGORY_VISUALS } from "../../lib/materialsDatabase";
import {
  ASSEN,
  type As,
  type Blok3d,
  type DeelLijn3d,
  type DeelVlak3d,
  type Detail3d,
  type Omgeving3d,
  type Rand3d,
  bevestigDelen,
  blokNaam,
  delenVerouderd,
  losVanVoorbeeld,
  markeerDelenVerouderd,
  nieuwId,
  randNormaal,
  rekenLambda3d,
} from "../../lib/thermal3dModel";
import { MaterialPicker } from "../construction/MaterialPicker";
import { Button } from "../ui/Button";
import { NumberInputBare } from "../ui/NumberInputBare";

interface TabelProps {
  detail: Detail3d;
  wijzig: (maak: (d: Detail3d) => Detail3d) => void;
}

const veldKlasse =
  "w-20 rounded border border-[var(--oaec-border)] bg-[var(--oaec-bg-input)] px-2 py-1 text-right text-sm tabular-nums text-on-surface focus:border-primary focus:outline-none";
const tekstKlasse =
  "w-36 rounded border border-[var(--oaec-border)] bg-[var(--oaec-bg-input)] px-2 py-1 text-sm text-on-surface focus:border-primary focus:outline-none";
const keuzeKlasse =
  "rounded border border-[var(--oaec-border)] bg-[var(--oaec-bg-input)] px-2 py-1 text-sm text-on-surface";

function Getal({
  waarde,
  label,
  min = -Infinity,
  leegMag = false,
  placeholder,
  onWijzig,
}: {
  waarde: number | null;
  label: string;
  min?: number;
  leegMag?: boolean;
  placeholder?: string;
  onWijzig: (v: number | null) => void;
}) {
  return (
    <NumberInputBare
      value={waarde}
      aria-label={label}
      placeholder={placeholder}
      className={veldKlasse}
      onCommit={(tekst) => {
        if (tekst === "") {
          if (leegMag) onWijzig(null);
          return;
        }
        const v = Number(tekst);
        if (Number.isFinite(v) && v >= min) onWijzig(v);
      }}
    />
  );
}

function Tabel({ koppen, children }: { koppen: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="text-xs text-on-surface-muted">
            {koppen.map((k, i) => (
              <th key={i} className="px-1 pb-1 font-medium">
                {k}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function Verwijder({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <Button variant="secondary" size="sm" onClick={onClick}>
      {label}
    </Button>
  );
}

// ---------------------------------------------------------------- omgevingen

export function OmgevingenTabel({ detail, wijzig }: TabelProps) {
  const { t } = useTranslation();
  const zet = (id: string, deel: Partial<Omgeving3d>) =>
    wijzig((d) => ({ ...d, omgevingen: d.omgevingen.map((o) => (o.id === id ? { ...o, ...deel } : o)) }));
  return (
    <>
      <Tabel koppen={[t("detail3d.naam"), "T [°C]", t("detail3d.rol"), ""]}>
        {detail.omgevingen.map((o) => (
          <tr key={o.id}>
            <td className="px-1 py-1">
              <input className={tekstKlasse} value={o.naam} aria-label={t("detail3d.naam")} onChange={(e) => zet(o.id, { naam: e.target.value })} />
            </td>
            <td className="px-1 py-1">
              <Getal waarde={o.t} label="T" onWijzig={(v) => zet(o.id, { t: v ?? o.t })} />
            </td>
            <td className="px-1 py-1">
              <select
                className={keuzeKlasse}
                aria-label={t("detail3d.rol")}
                value={o.id === detail.binnenId ? "binnen" : o.id === detail.buitenId ? "buiten" : "anders"}
                onChange={(e) =>
                  wijzig((d) => {
                    if (e.target.value === "binnen") return { ...d, binnenId: o.id, buitenId: d.buitenId === o.id ? d.binnenId : d.buitenId };
                    if (e.target.value === "buiten") return { ...d, buitenId: o.id, binnenId: d.binnenId === o.id ? d.buitenId : d.binnenId };
                    return d;
                  })
                }
              >
                <option value="binnen">{t("detail3d.binnen")}</option>
                <option value="buiten">{t("detail3d.buiten")}</option>
                <option value="anders">{t("detail3d.andereOmgeving")}</option>
              </select>
            </td>
            <td className="px-1 py-1">
              {o.id !== detail.binnenId && o.id !== detail.buitenId && (
                <Verwijder
                  label={t("detail3d.verwijder")}
                  onClick={() =>
                    wijzig((d) =>
                      losVanVoorbeeld({ ...d, omgevingen: d.omgevingen.filter((x) => x.id !== o.id), randen: d.randen.filter((r) => r.omgevingId !== o.id) }),
                    )
                  }
                />
              )}
            </td>
          </tr>
        ))}
      </Tabel>
      <Button
        className="mt-2"
        variant="secondary"
        size="sm"
        onClick={() =>
          wijzig((d) => losVanVoorbeeld({ ...d, omgevingen: [...d.omgevingen, { id: nieuwId(), naam: `${t("detail3d.omgeving")} ${d.omgevingen.length + 1}`, t: 10 }] }))
        }
      >
        {t("detail3d.omgevingToevoegen")}
      </Button>
      <p className="mt-2 text-xs text-on-surface-muted">{t("detail3d.omgevingenUitleg")}</p>
    </>
  );
}

// ---------------------------------------------------------------- blokken

export function BlokkenTabel({ detail, wijzig, gekozen, onKies }: TabelProps & { gekozen: string | null; onKies: (id: string | null) => void }) {
  const { t } = useTranslation();
  const [kiezer, setKiezer] = useState<{ id: string; rect: DOMRect } | null>(null);
  const zet = (id: string, deel: Partial<Blok3d>) =>
    wijzig((d) => markeerDelenVerouderd(losVanVoorbeeld({ ...d, blokken: d.blokken.map((b) => (b.id === id ? { ...b, ...deel } : b)) })));

  return (
    <>
      <Tabel koppen={["#", t("detail3d.materiaal"), "x [mm]", "y [mm]", "z [mm]", "dx [mm]", "dy [mm]", "dz [mm]", "λ [W/(m·K)]", ""]}>
        {detail.blokken.map((b, i) => {
          const m = getMaterialById(b.materiaalId);
          const lambdaDb = rekenLambda3d({ ...b, lambdaEigen: null });
          return (
            <tr key={b.id} className={b.id === gekozen ? "bg-[var(--oaec-hover)]" : ""} onClick={() => onKies(b.id)}>
              <td className="px-1 py-1 tabular-nums text-on-surface-muted">{i + 1}</td>
              <td className="px-1 py-1">
                <button
                  type="button"
                  className="flex items-center gap-2 rounded border border-[var(--oaec-border)] px-2 py-1 text-left hover:bg-[var(--oaec-hover)]"
                  onClick={(e) => setKiezer({ id: b.id, rect: e.currentTarget.getBoundingClientRect() })}
                >
                  <span className="h-3 w-3 rounded-sm" style={{ background: m ? MATERIAL_CATEGORY_VISUALS[m.category].color : "#999" }} />
                  <span className="max-w-[12rem] truncate">{blokNaam(b)}</span>
                </button>
              </td>
              {ASSEN.map((as) => (
                <td key={as} className="px-1 py-1">
                  <Getal waarde={b[as]} label={as} onWijzig={(v) => zet(b.id, { [as]: v ?? b[as] })} />
                </td>
              ))}
              {ASSEN.map((as) => {
                const m2 = `d${as}` as const;
                return (
                  <td key={as} className="px-1 py-1">
                    <Getal waarde={b[m2]} label={m2} min={0.001} onWijzig={(v) => zet(b.id, { [m2]: v ?? b[m2] })} />
                  </td>
                );
              })}
              <td className="px-1 py-1">
                <Getal
                  waarde={b.lambdaEigen}
                  label="λ"
                  min={0}
                  leegMag
                  placeholder={lambdaDb === null ? "?" : lambdaDb.toFixed(3)}
                  onWijzig={(v) => zet(b.id, { lambdaEigen: v })}
                />
              </td>
              <td className="px-1 py-1">
                <Verwijder label={t("detail3d.verwijder")} onClick={() => wijzig((d) => markeerDelenVerouderd(losVanVoorbeeld({ ...d, blokken: d.blokken.filter((x) => x.id !== b.id) })))} />
              </td>
            </tr>
          );
        })}
      </Tabel>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            const id = nieuwId();
            wijzig((d) => {
              const basis = d.blokken.find((b) => b.id === gekozen) ?? d.blokken[d.blokken.length - 1];
              return markeerDelenVerouderd(losVanVoorbeeld({
                ...d,
                blokken: [...d.blokken, { id, materiaalId: basis?.materiaalId ?? "metselwerk-kalkzandsteen", lambdaEigen: null, x: basis ? basis.x + basis.dx : 0, y: basis?.y ?? 0, z: basis?.z ?? 0, dx: 100, dy: basis?.dy ?? 500, dz: basis?.dz ?? 500 }],
              }));
            });
            onKies(id);
          }}
        >
          {t("detail3d.blokToevoegen")}
        </Button>
      </div>
      <p className="mt-2 text-xs text-on-surface-muted">{t("detail3d.blokkenUitleg")}</p>
      {kiezer && (
        <MaterialPicker
          anchorRect={kiezer.rect}
          onClose={() => setKiezer(null)}
          onSelect={(mat) => {
            zet(kiezer.id, { materiaalId: mat.id, naam: undefined, lambdaEigen: null });
            setKiezer(null);
          }}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------- randen

export function RandenTabel({ detail, wijzig }: TabelProps) {
  const { t } = useTranslation();
  const zet = (id: string, deel: Partial<Rand3d>) =>
    wijzig((d) => markeerDelenVerouderd(losVanVoorbeeld({ ...d, randen: d.randen.map((r) => (r.id === id ? { ...r, ...deel } : r)) })));
  const velden = ["x1", "y1", "z1", "x2", "y2", "z2"] as const;
  return (
    <>
      <Tabel koppen={[t("detail3d.naam"), t("detail3d.omgeving"), ...velden.map((v) => `${v} [mm]`), "Rs [m²·K/W]", t("detail3d.vlak"), ""]}>
        {detail.randen.map((r, i) => {
          const n = randNormaal(r);
          return (
            <tr key={r.id}>
              <td className="px-1 py-1">
                <input className={tekstKlasse} value={r.naam ?? ""} placeholder={`${t("detail3d.rand")} ${i + 1}`} aria-label={t("detail3d.naam")} onChange={(e) => zet(r.id, { naam: e.target.value || undefined })} />
              </td>
              <td className="px-1 py-1">
                <select className={keuzeKlasse} aria-label={t("detail3d.omgeving")} value={r.omgevingId} onChange={(e) => zet(r.id, { omgevingId: e.target.value })}>
                  {detail.omgevingen.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.naam}
                    </option>
                  ))}
                </select>
              </td>
              {velden.map((v) => (
                <td key={v} className="px-1 py-1">
                  <Getal waarde={r[v]} label={v} onWijzig={(w) => zet(r.id, { [v]: w ?? r[v] })} />
                </td>
              ))}
              <td className="px-1 py-1">
                <Getal waarde={r.rs} label="Rs" min={0} onWijzig={(w) => zet(r.id, { rs: w ?? r.rs })} />
              </td>
              <td className={`px-1 py-1 text-xs ${n ? "text-on-surface-muted" : "text-red-500"}`}>{n ? t("detail3d.vlakLoodrecht", { as: n }) : t("detail3d.geenVlak")}</td>
              <td className="px-1 py-1">
                <Verwijder label={t("detail3d.verwijder")} onClick={() => wijzig((d) => markeerDelenVerouderd(losVanVoorbeeld({ ...d, randen: d.randen.filter((x) => x.id !== r.id) })))} />
              </td>
            </tr>
          );
        })}
      </Tabel>
      <Button
        className="mt-2"
        variant="secondary"
        size="sm"
        onClick={() =>
          wijzig((d) =>
            markeerDelenVerouderd(
              losVanVoorbeeld({
                ...d,
                randen: [...d.randen, { id: nieuwId(), omgevingId: d.buitenId, x1: 0, y1: 0, z1: 0, x2: 0, y2: 500, z2: 500, rs: 0.04 }],
              }),
            ),
          )
        }
      >
        {t("detail3d.randToevoegen")}
      </Button>
      <p className="mt-2 text-xs text-on-surface-muted">{t("detail3d.randenUitleg")}</p>
    </>
  );
}

// ---------------------------------------------------------------- delen voor chi

function VerouderdMelding({ wijzig }: { wijzig: TabelProps["wijzig"] }) {
  const { t } = useTranslation();
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2 rounded border border-amber-400 px-2 py-1 text-xs text-amber-700" role="status" data-testid="delen-verouderd">
      <span>{t("detail3d.delenVerouderd")}</span>
      <Button variant="secondary" size="sm" onClick={() => wijzig(bevestigDelen)}>
        {t("detail3d.delenBevestigen")}
      </Button>
    </div>
  );
}

export function DelenVlakTabel({ detail, wijzig }: TabelProps) {
  const { t } = useTranslation();
  const zet = (id: string, deel: Partial<DeelVlak3d>) =>
    wijzig((d) => ({ ...d, delenVlak: d.delenVlak.map((x) => (x.id === id ? { ...x, ...deel, verouderd: undefined } : x)) }));
  return (
    <>
      {delenVerouderd(detail) && <VerouderdMelding wijzig={wijzig} />}
      <Tabel koppen={[t("detail3d.naam"), "U [W/(m²·K)]", "A [m²]", "U·A [W/K]", t("detail3d.bron"), ""]}>
        {detail.delenVlak.map((x) => (
          <tr key={x.id} className={x.verouderd ? "text-amber-600" : undefined}>
            <td className="px-1 py-1">
              <input className={tekstKlasse} value={x.naam} aria-label={t("detail3d.naam")} onChange={(e) => zet(x.id, { naam: e.target.value })} />
            </td>
            <td className="px-1 py-1">
              <Getal waarde={x.u} label="U" min={0} onWijzig={(v) => zet(x.id, { u: v ?? x.u, bron: t("detail3d.handmatig") })} />
            </td>
            <td className="px-1 py-1">
              <Getal waarde={x.oppervlak} label="A" min={0} onWijzig={(v) => zet(x.id, { oppervlak: v ?? x.oppervlak, bron: t("detail3d.handmatig") })} />
            </td>
            <td className="px-1 py-1 tabular-nums">{(x.u * x.oppervlak).toFixed(4)}</td>
            <td className="max-w-[20rem] px-1 py-1 text-xs text-on-surface-muted">{x.bron}</td>
            <td className="px-1 py-1">
              <Verwijder label={t("detail3d.verwijder")} onClick={() => wijzig((d) => ({ ...d, delenVlak: d.delenVlak.filter((y) => y.id !== x.id) }))} />
            </td>
          </tr>
        ))}
      </Tabel>
      <Button
        className="mt-2"
        variant="secondary"
        size="sm"
        onClick={() => wijzig((d) => ({ ...d, delenVlak: [...d.delenVlak, { id: nieuwId(), naam: `${t("detail3d.deel")} ${d.delenVlak.length + 1}`, u: 0, oppervlak: 0, bron: t("detail3d.handmatig") }] }))}
      >
        {t("detail3d.deelToevoegen")}
      </Button>
    </>
  );
}

export function DelenLijnTabel({
  detail,
  wijzig,
  psiUitSnede,
  bezigMet,
}: TabelProps & { psiUitSnede: (deel: DeelLijn3d) => void; bezigMet: string | null }) {
  const { t } = useTranslation();
  const zet = (id: string, deel: Partial<DeelLijn3d>) =>
    wijzig((d) => ({ ...d, delenLijn: d.delenLijn.map((x) => (x.id === id ? { ...x, ...deel, verouderd: undefined } : x)) }));
  return (
    <>
      {delenVerouderd(detail) && <VerouderdMelding wijzig={wijzig} />}
      <Tabel koppen={[t("detail3d.naam"), "ψ [W/(m·K)]", "l [mm]", "ψ·l [W/K]", t("detail3d.snede"), t("detail3d.bron"), ""]}>
        {detail.delenLijn.map((x) => (
          <tr key={x.id} className={x.verouderd ? "text-amber-600" : undefined}>
            <td className="px-1 py-1">
              <input className={tekstKlasse} value={x.naam} aria-label={t("detail3d.naam")} onChange={(e) => zet(x.id, { naam: e.target.value })} />
            </td>
            <td className="px-1 py-1">
              <Getal waarde={x.psi} label="ψ" leegMag placeholder="?" onWijzig={(v) => zet(x.id, { psi: v, bron: v === null ? t("detail3d.psiOnbepaald") : t("detail3d.handmatig") })} />
            </td>
            <td className="px-1 py-1">
              <Getal waarde={x.lengte} label="l" min={0} onWijzig={(v) => zet(x.id, { lengte: v ?? x.lengte })} />
            </td>
            <td className="px-1 py-1 tabular-nums">{x.psi === null ? "?" : ((x.psi * x.lengte) / 1000).toFixed(4)}</td>
            <td className="px-1 py-1">
              <div className="flex items-center gap-1">
                <select
                  className={keuzeKlasse}
                  aria-label={t("detail3d.snedeAs")}
                  value={x.snede?.as ?? ""}
                  onChange={(e) => zet(x.id, { snede: e.target.value ? { as: e.target.value as As, plaats: x.snede?.plaats ?? 0 } : null })}
                >
                  <option value="">–</option>
                  {ASSEN.map((as) => (
                    <option key={as} value={as}>
                      {as} =
                    </option>
                  ))}
                </select>
                {x.snede && <Getal waarde={x.snede.plaats} label={t("detail3d.plaats")} onWijzig={(v) => zet(x.id, { snede: { as: x.snede!.as, plaats: v ?? x.snede!.plaats } })} />}
                {x.snede && (
                  <Button variant="secondary" size="sm" disabled={bezigMet !== null} onClick={() => psiUitSnede(x)}>
                    {bezigMet === x.id ? t("detail3d.snedeBezig") : t("detail3d.psiUitSnede")}
                  </Button>
                )}
              </div>
            </td>
            <td className="max-w-[20rem] px-1 py-1 text-xs text-on-surface-muted">{x.bron}</td>
            <td className="px-1 py-1">
              <Verwijder label={t("detail3d.verwijder")} onClick={() => wijzig((d) => ({ ...d, delenLijn: d.delenLijn.filter((y) => y.id !== x.id) }))} />
            </td>
          </tr>
        ))}
      </Tabel>
      <Button
        className="mt-2"
        variant="secondary"
        size="sm"
        onClick={() => wijzig((d) => ({ ...d, delenLijn: [...d.delenLijn, { id: nieuwId(), naam: `${t("detail3d.lijn")} ${d.delenLijn.length + 1}`, psi: null, lengte: 1000, bron: t("detail3d.psiOnbepaald"), snede: null }] }))}
      >
        {t("detail3d.lijnToevoegen")}
      </Button>
      <p className="mt-2 text-xs text-on-surface-muted">{t("detail3d.delenUitleg")}</p>
    </>
  );
}
