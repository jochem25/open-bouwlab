import { expect, it, vi } from "vitest";

import { RequiredNumberField } from "./fields";

it("leegmaken van een verplicht getal geeft geen waarde door, 0 wel", () => {
  const onChange = vi.fn();
  const field = RequiredNumberField({ label: "U", value: 1.4, onChange });
  field.props.onChange(null);
  expect(onChange).not.toHaveBeenCalled();
  field.props.onChange(0);
  expect(onChange).toHaveBeenCalledWith(0);
});
