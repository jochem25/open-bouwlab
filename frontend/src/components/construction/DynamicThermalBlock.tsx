import {
  DYNAMIC_EXPLANATIONS,
  DYNAMIC_KERNEL_VERSION,
  type DynamicResult,
  INHOMOGENEOUS_NOTE,
} from "../../lib/dynamicThermal";
import { deriveDynamicMethodLabel } from "../../lib/dynamicVerification";


interface Props {
  result: DynamicResult;
}

/** Blok "Zomer / dynamisch" naast de Rc in de Rc-calculator. */
export function DynamicThermalBlock({ result }: Props) {
  return (
    <div className="mt-2 border-t border-[var(--oaec-border)] pt-2" data-testid="dynamic-thermal-block">
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-sm">
        <span className="text-xs font-semibold uppercase tracking-wide text-on-surface-muted">
          Zomer / dynamisch
        </span>
        {result.ok ? (
          <>
            <span className="text-on-surface-muted" title={DYNAMIC_EXPLANATIONS.timeShift}>
              faseverschuiving{" "}
              <strong className="text-on-surface">{result.props.timeShift12.toFixed(1)}</strong> u
            </span>
            <span className="text-on-surface-muted" title={DYNAMIC_EXPLANATIONS.decrement}>
              demping f ={" "}
              <strong className="text-on-surface">{result.props.decrementFactor.toFixed(2)}</strong>
            </span>
            <span className="text-on-surface-muted" title={DYNAMIC_EXPLANATIONS.y12}>
              |Y<sub>12</sub>| ={" "}
              <strong className="text-on-surface">{result.props.y12.toFixed(3)}</strong> W/m{"²"}K
            </span>
            <span className="text-on-surface-muted" title={DYNAMIC_EXPLANATIONS.kappa1}>
              {"κ"}
              <sub>1</sub> ={" "}
              <strong className="text-on-surface">{result.props.kappa1.toFixed(1)}</strong> kJ/m{"²"}K
            </span>
          </>
        ) : (
          <span className="text-xs text-on-surface-muted">{result.reason}</span>
        )}
      </div>
      <div className="mt-1 text-xs text-on-surface-muted">
        {deriveDynamicMethodLabel()}. Periode 24 h, zelfde Rsi/Rse als de Rc. Rekenkern {DYNAMIC_KERNEL_VERSION}.
        {result.ok && result.inhomogeneousIgnored && <> {INHOMOGENEOUS_NOTE}</>}
      </div>
    </div>
  );
}
