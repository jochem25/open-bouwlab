/**
 * Naakte numerieke invoer zonder label/unit-wrapper — bedoeld voor plekken
 * waar `<Input>` te zwaar is (tabel-rijen, compacte forms).
 *
 * Hetzelfde decimaal-commit-patroon als `Input` voor `type="number"` en
 * `EditableCell`: text-input + inputMode=decimal + draft-state + commit op
 * blur/Enter, accepteert zowel `,` als `.` als decimaalseparator.
 *
 * Voorkomt de "5.02"-bug van native `<input type="number">` op nl-NL Chrome
 * (waar `.` mid-typing tot een lege intermediate value leidt en de cursor
 * naar de decimaalplek springt).
 */
import {
  type FocusEvent,
  type InputHTMLAttributes,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from "react";

import { committableDecimal, isPartialDecimal } from "../../lib/decimalInput";

interface NumberInputBareProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> {
  value: number | string | null | undefined;
  /** Wordt aangeroepen op blur/Enter met de genormaliseerde string-waarde
   *  ("." als decimaalseparator). Empty string betekent leeg veld. */
  onCommit: (value: string) => void;
  /**
   * Ook tijdens het typen doorgeven zodra er een geldig getal staat (live
   * meerekenen). Het veld blijft de getypte tekst tonen, dus "0,05" is
   * gewoon te typen. Leegmaken wordt pas bij blur/Enter doorgegeven.
   */
  live?: boolean;
}

export function NumberInputBare({
  value,
  onCommit,
  live = false,
  onBlur,
  onKeyDown,
  ...rest
}: NumberInputBareProps) {
  const initial = value == null || value === "" ? "" : String(value);
  const [draft, setDraft] = useState<string>(initial);
  const [editing, setEditing] = useState(false);
  const lastCommittedRef = useRef<string>(initial);

  useEffect(() => {
    if (!editing) {
      const incoming = value == null || value === "" ? "" : String(value);
      setDraft(incoming);
      lastCommittedRef.current = incoming;
    }
  }, [value, editing]);

  const commit = (rawDraft: string) => {
    const normalized = committableDecimal(rawDraft);
    if (normalized === null || normalized === lastCommittedRef.current) return;
    lastCommittedRef.current = normalized;
    onCommit(normalized);
  };

  return (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      value={editing ? draft : initial}
      onFocus={() => {
        setDraft(initial);
        setEditing(true);
      }}
      onChange={(e) => {
        if (!isPartialDecimal(e.target.value)) return;
        setDraft(e.target.value);
        if (live && e.target.value.trim() !== "") commit(e.target.value);
      }}
      onBlur={(e: FocusEvent<HTMLInputElement>) => {
        setEditing(false);
        commit(draft);
        onBlur?.(e);
      }}
      onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter") {
          commit(draft);
          (e.currentTarget as HTMLInputElement).blur();
        }
        onKeyDown?.(e);
      }}
    />
  );
}
