import { useRef } from "react";
import { cn } from "./cn";
import { IconClose, IconSearch } from "./icons";

interface Props {
  value: string;
  onChange: (value: string) => void;
  // Accessible name
  label: string;
  placeholder?: string;
  id?: string;
  autoFocus?: boolean;
  className?: string;
  inputClassName?: string;
}

// A search pill with its own clear button; the browser's cross is hidden in the preset.
export function SearchField({ value, onChange, label, placeholder, id, autoFocus, className, inputClassName }: Props) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className={cn("search-field", className)}>
      <IconSearch className="search-field-icon" />
      <input
        ref={input}
        id={id}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        autoFocus={autoFocus}
        className={cn("field", inputClassName)}
      />
      <button
        type="button"
        className="search-field-clear"
        data-shown={value !== ""}
        disabled={value === ""}
        aria-label="Kosongkan pencarian"
        onClick={() => {
          onChange("");
          input.current?.focus();
        }}
      >
        <IconClose />
      </button>
    </div>
  );
}
