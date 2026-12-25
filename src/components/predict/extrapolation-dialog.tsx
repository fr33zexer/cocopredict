"use client";

import { useEffect, useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";
import type { ScenarioInput } from "@/lib/prediction";
import type { Outside } from "./use-prediction";

/** Asks before showing a number for input the model has never seen. */
export function ExtrapolationDialog({ confirm, onCancel, onProceed }: {
  confirm: { outside: Outside[]; scenarios: ScenarioInput[] } | null;
  onCancel: () => void;
  onProceed: (scenarios: ScenarioInput[]) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();

  useEffect(() => {
    if (confirm) dialog.current?.showModal();
    else dialog.current?.close();
  }, [confirm]);

  const several = (confirm?.scenarios.length ?? 0) > 1;
  return (
    <dialog ref={dialog} onClose={onCancel} aria-labelledby={title}
      className="m-auto w-[min(30rem,calc(100vw-2rem))] border border-ochre bg-paper p-6 text-charcoal backdrop:bg-charcoal/60">
      <h2 id={title} className="font-display text-3xl text-forest">Di luar rentang data latih</h2>
      <p className="mt-2 text-sm leading-relaxed">Model belum pernah melihat data seperti ini, jadi hasilnya bisa meleset jauh.</p>
      <ul className="mt-3 list-disc pl-5 text-sm">
        {confirm?.outside.flatMap(o => o.warnings.map(w => (
          <li key={o.scenario + w.feature}>
            {several && `Skenario ${o.scenario + 1}: `}{w.feature === "treeAgeYears" ? "umur" : "luas"} {formatNumber(w.value, 6)}{" "}
            (data latih {formatNumber(w.min, 6)} sampai {formatNumber(w.max, 6)})
          </li>
        )))}
      </ul>
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onCancel}>Batal</Button>
        <Button type="button" onClick={() => confirm && onProceed(confirm.scenarios)}>Tetap hitung</Button>
      </div>
    </dialog>
  );
}
