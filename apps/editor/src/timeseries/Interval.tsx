import { useId, useRef, useState } from "react";
import { ZoomIn } from "lucide-react";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import { FieldError } from "../ui/primitives.tsx";
import { i18n } from "../i18n.ts";
import { Fold } from "./Controls.tsx";
import { format } from "./draw.ts";
import { parseSI, type Range } from "./geometry.ts";

/** The head of the measurement table: the cursor times and what can be done with the interval between them. */
export function Interval({ open, toggle, cursors, digits, full, move, zoom }: {
  open: boolean;
  toggle(): void;
  cursors: Range;
  digits: number;
  full: Range;
  move(cursors: Range): void;
  zoom(range: Range): void;
}) {
  const [a, b] = cursors;
  return (
    <div className="series-row series-tools">
      <div>
        <Fold open={open} toggle={toggle} />
        <CursorTime letter="A" value={a} digits={digits} full={full} change={time => move([time, b])} />
        <CursorTime letter="B" value={b} digits={digits} full={full} change={time => move([a, time])} />
        <span>Δt {format(b - a)}</span>
      </div>
      <div className="series-end">
        <Button size="sm" variant="outline" disabled={a === b} onClick={() => zoom([Math.min(a, b), Math.max(a, b)])}>
          <ZoomIn />
          {i18n.t("Zoom to A–B")}
        </Button>
      </div>
    </div>
  );
}

function CursorTime({ letter, value, digits, full, change }: {
  letter: string;
  value: number;
  digits: number;
  full: Range;
  change(time: number): void;
}) {
  // The width of the button that the field replaces, so that the row does not wrap.
  const [editing, setEditing] = useState<number>();
  const [invalid, setInvalid] = useState(false);
  const restore = useRef(false);
  const id = useId();
  const label = i18n.t("Time of cursor {{letter}}", { letter });
  function close() {
    setEditing(undefined);
    setInvalid(false);
  }
  if (editing) return (
    <label>
      {letter}
      <Input compact autoFocus aria-label={label} defaultValue={value} className="px-2 ring-inset" style={{ width: Math.max(80, editing) }}
        aria-invalid={invalid || undefined} aria-describedby={invalid ? id : undefined}
        onFocus={event => event.currentTarget.select()}
        onBlur={close}
        onChange={() => setInvalid(false)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
          event.preventDefault();
          event.stopPropagation();
          if (event.key === "Enter") {
            const time = parseSI(event.currentTarget.value);
            if (!(Math.abs(time) <= Number.MAX_SAFE_INTEGER)) return setInvalid(true);
            // Dragging a cursor also stops at the ends of the recording.
            change(Math.max(full[0], Math.min(full[1], time)));
          }
          restore.current = true;
          close();
        }} />
      <FieldError id={id} side="top" passive>{invalid && i18n.t("Enter a valid time.")}</FieldError>
    </label>
  );
  return (
    <Button size="sm" variant="outline" title={label + ": " + value} onClick={event => setEditing(event.currentTarget.offsetWidth)}
      ref={button => {
        if (button && restore.current) {
          restore.current = false;
          button.focus();
        }
      }}>
      {letter} {Number(value.toPrecision(digits))}
    </Button>
  );
}
