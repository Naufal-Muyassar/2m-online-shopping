import { createContext, useContext, useState, type FormEvent, type FormHTMLAttributes } from "react";

type Fault = "missing" | "short" | "format";

const Faults = createContext<Record<string, Fault>>({});

const DEFAULT_TEXT: Record<Fault, string> = {
  missing: "Isi dulu bagian ini.",
  short: "Terlalu pendek.",
  format: "Format belum benar.",
};

type Control = HTMLInputElement | HTMLTextAreaElement;

const controlsOf = (form: HTMLFormElement) => [...form.elements].filter((el): el is Control => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement);

const faultOf = ({ validity, value, required }: Control): Fault | null =>
  validity.valueMissing || (required && value.trim() === "") ? "missing" : validity.tooShort ? "short" : validity.valid ? null : "format";

// Checks `required`, `minLength` and `type` like the browser, but answers in the page with `FieldError` instead of the
// browser's own bubble (which follows the browser's language and look). Each checked field needs a `name`.
export function Form({ onSubmit, children, ...rest }: FormHTMLAttributes<HTMLFormElement>) {
  const [faults, setFaults] = useState<Record<string, Fault>>({});

  const mark = (el: Control, fault: Fault | null) => {
    if (!fault) return el.removeAttribute("aria-invalid");
    el.setAttribute("aria-invalid", "true");
    el.setAttribute("aria-errormessage", `fault-${el.name}`);
  };

  const submit = (e: FormEvent<HTMLFormElement>) => {
    const next: Record<string, Fault> = {};
    let first: Control | undefined;
    for (const el of controlsOf(e.currentTarget)) {
      if (!el.name || !el.willValidate) continue;
      const fault = faultOf(el);
      mark(el, fault);
      if (!fault) continue;
      next[el.name] = fault;
      first ??= el;
    }
    setFaults(next);
    if (!first) return onSubmit?.(e);
    e.preventDefault();
    first.focus();
  };

  // A corrected field drops its message at once; a new mistake waits for the next submit.
  const recheck = (e: FormEvent<HTMLFormElement>) => {
    const el = e.target;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) || !faults[el.name] || faultOf(el)) return;
    mark(el, null);
    setFaults(({ [el.name]: _fixed, ...others }) => others);
  };

  return (
    <Faults.Provider value={faults}>
      <form noValidate onSubmit={submit} onInput={recheck} {...rest}>
        {children}
      </form>
    </Faults.Provider>
  );
}

export function FieldError({ name, ...text }: { name: string } & Partial<Record<Fault, string>>) {
  const fault = useContext(Faults)[name];
  if (!fault) return null;
  return (
    <span id={`fault-${name}`} role="alert" className="field-error">
      {text[fault] ?? DEFAULT_TEXT[fault]}
    </span>
  );
}
