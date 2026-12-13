import { useId, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { readBaseYen } from "./engine/planInputs";
import { yen } from "./settlementDisplay";

export function amountLabel(value: string) {
  const amount = readBaseYen(value);
  return amount ? yen(amount) : "未入力";
}

// 1件なら直接入力。複数になったら編集中の行だけを展開する。
export default function EditorRow({
  single,
  title,
  detail,
  invalid,
  open,
  toggle,
  children,
}: {
  single: boolean;
  title: ReactNode;
  detail: string;
  invalid: boolean;
  open: boolean;
  toggle: () => void;
  children: ReactNode;
}) {
  const panel = useId();
  if (single) return children;
  return (
    <div className="editor-row">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        onClick={toggle}
      >
        <span>{title}</span>
        <small>{detail}</small>
        {invalid && <small className="error">入力を確認してください</small>}
        <ChevronDown aria-hidden="true" />
      </button>
      <div hidden={!open} id={panel}>
        {children}
      </div>
    </div>
  );
}
