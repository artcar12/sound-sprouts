import { type FocusEvent, type MouseEvent, type ReactNode, useCallback, useEffect, useId, useState } from "react";

import { useText } from "./text";

/**
 * Field hints for a form whose submit is held back by missing or wrong input (TASK-49).
 *
 * A form passes its blockers: an ordered map of field key to the message saying what that
 * field needs, or a falsy value when the field is fine. While any field blocks, the submit
 * button is `aria-disabled` (it looks disabled but stays focusable and tappable) instead of
 * `disabled`; real `disabled` is kept for a request in flight, which never shows field
 * messages. Nothing is flagged on first load. Trying to submit (the button, Enter in a field)
 * or focusing the held-back button reveals the messages, and a submit attempt also focuses the
 * first blocked field. Each message goes away once its field is filled, and once nothing
 * blocks the form forgets it was revealed, so a form cleared after a save starts quiet again.
 *
 * - `input(key, ...hintIds)` spreads onto an input, select or textarea: its id, `aria-invalid`
 *   while revealed and blocking, and `aria-describedby` naming the message and any other hint
 *   ids passed (an example line, say).
 * - `group(key)` spreads onto a list or picker that blocks as a whole (no input of its own): its
 *   id, `aria-describedby`, and the `field-invalid` class for the highlight. ARIA does not allow
 *   `aria-invalid` on a group or list, so the class carries the visual part.
 * - `error(key)` is the message to render under the field (nothing until revealed).
 * - `button(busy)` spreads onto the submit button; `stop()` goes at the top of a submit handler
 *   and returns true (having revealed) when the form is blocked; `guard(fn)` wraps a type=button
 *   click handler the same way.
 */
export type Blockers<K extends string> = Record<K, string | false | null | undefined>;

export type FieldHints<K extends string> = {
  blocked: boolean;
  shown: boolean;
  input: (key: K, ...hintIds: (string | false | null | undefined)[]) => InputProps;
  group: (key: K, className?: string) => GroupProps;
  error: (key: K) => ReactNode;
  button: (busy?: boolean) => ButtonProps;
  stop: () => boolean;
  guard: (fn: () => void) => (e?: MouseEvent) => void;
  reveal: () => void;
  /** An id for something tied to a field, such as its example line: `id("meant", "example")`. */
  id: (key: K, suffix: string) => string;
};

type InputProps = { id: string; "aria-invalid"?: true; "aria-describedby": string | undefined };
type GroupProps = { id: string; className: string | undefined; "aria-describedby": string | undefined };
type ButtonProps = {
  disabled: boolean;
  "aria-disabled"?: true;
  "aria-describedby": string | undefined;
  onFocus?: (e: FocusEvent) => void;
};

const FOCUSABLE = "input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])";

export function useFieldHints<K extends string>(blockers: Blockers<K>): FieldHints<K> {
  const base = useId();
  const [shown, setShown] = useState(false);
  const keys = (Object.keys(blockers) as K[]).filter((k) => !!blockers[k]);
  const blocked = keys.length > 0;

  useEffect(() => {
    if (!blocked) setShown(false);
  }, [blocked]);

  const fieldId = (key: K) => `${base}-${key}`;
  const errorId = (key: K) => `${base}-${key}-error`;
  const showing = (key: K) => shown && !!blockers[key];
  const describedBy = (...ids: (string | false | null | undefined)[]) => ids.filter(Boolean).join(" ") || undefined;

  const reveal = useCallback(() => setShown(true), []);
  const first = keys[0];
  const firstId = first === undefined ? null : fieldId(first);

  const stop = () => {
    if (!blocked) return false;
    setShown(true);
    const el = firstId ? document.getElementById(firstId) : null;
    if (el) {
      const target = el.matches(FOCUSABLE) ? el : el.querySelector<HTMLElement>(FOCUSABLE);
      if (target) target.focus();
      else el.scrollIntoView?.({ block: "center" });
    }
    return true;
  };

  return {
    blocked,
    shown,
    reveal,
    stop,
    id: (key, suffix) => `${fieldId(key)}-${suffix}`,
    input: (key, ...hintIds) => ({
      id: fieldId(key),
      ...(showing(key) ? { "aria-invalid": true as const } : {}),
      "aria-describedby": describedBy(showing(key) && errorId(key), ...hintIds),
    }),
    group: (key, className) => ({
      id: fieldId(key),
      className: [className, showing(key) && "field-invalid"].filter(Boolean).join(" ") || undefined,
      "aria-describedby": describedBy(showing(key) && errorId(key)),
    }),
    error: (key) =>
      showing(key) ? (
        <p id={errorId(key)} className="field-error">
          {blockers[key]}
        </p>
      ) : null,
    button: (busy = false) => ({
      disabled: busy,
      ...(blocked && !busy ? { "aria-disabled": true as const, onFocus: reveal } : {}),
      "aria-describedby": shown && !busy ? describedBy(...keys.map(errorId)) : undefined,
    }),
    guard: (fn) => (e) => {
      e?.preventDefault();
      if (!stop()) fn();
    },
  };
}

/**
 * The example under a field, in place of a placeholder that reads as a filled value. It goes
 * right after the field's label (outside it, so it is not part of the field's name), and the
 * field points at it with `aria-describedby` (pass the id to `input()`).
 */
export function ExampleHint({ id, example }: { id: string; example: string }) {
  const { t } = useText();
  return (
    <p id={id} className="hint example">
      {t("parent.fieldHint.example", { example })}
    </p>
  );
}
