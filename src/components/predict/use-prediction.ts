"use client";

import { useRef, useState } from "react";
import { callApi, describeFailure, jsonInit } from "@/components/data/admin/api";
import type { ScenarioInput, Warning } from "@/lib/prediction";
import type { PredictionResponse } from "@/server/prediction/service";

export type Outside = { scenario: number; warnings: Extract<Warning, { code: "OUTSIDE_TRAINING_RANGE" }>[] };

/** Calls POST /api/predict and handles the extrapolation confirmation. Shared by the home bar and the form. */
export function usePrediction(datasetId: string) {
  const [result, setResult] = useState<{ data: PredictionResponse; confirmed: boolean } | null>(null);
  const [confirm, setConfirm] = useState<{ outside: Outside[]; scenarios: ScenarioInput[] } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);

  // Any edit discards the shown result, so it can never be read as belonging to new input.
  function reset() {
    latest.current += 1;
    setResult(null);
    setConfirm(null);
    setError("");
    setBusy(false);
  }

  async function run(scenarios: ScenarioInput[], confirmed = false) {
    reset();
    const request = latest.current;
    setBusy(true);
    const response = await callApi<PredictionResponse>("/api/predict",
      jsonInit("POST", { datasetId, scenarios, confirmExtrapolation: confirmed }));
    if (request !== latest.current) return; // the input changed while waiting
    setBusy(false);
    if (response.ok) {
      setResult({ data: response.data, confirmed });
    } else if (response.code === "EXTRAPOLATION_CONFIRMATION_REQUIRED") {
      setConfirm({ outside: (response.details as { scenarios: Outside[] }).scenarios, scenarios });
    } else {
      setError(describeFailure(response));
    }
  }

  return { result, confirm, error, busy, run, reset, cancel: () => setConfirm(null) };
}
