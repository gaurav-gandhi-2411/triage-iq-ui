// /eval staleness fixes (2026-10-12, found in the post-#161 browser check):
//  1. no multi-column "Resolution Predictor Results" header over empty columns when the served
//     block exists (only a one-line retraction remains);
//  2. owner wording (ADR-0064) with the tail share rendered from data, never typed in;
//  3. section 5 shows the served vscode coverage (82.7%), names the split, and no stale 74.6% /
//     68.3% / 74.1% numbers anywhere on the page;
//  4. no console errors, and a malformed tail block degrades to the wording without the clause.
import { cleanup, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import Eval from "./Eval";
import servedRaw from "../test/fixtures/core-served-eval-summary.json?raw";
import k8s35dRaw from "../test/fixtures/core-k8s-35d-overlay.json?raw";
import baselineRaw from "../test/fixtures/core-main-eval-baseline.json?raw";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const SERVED = JSON.parse(servedRaw) as Json;
const OVERLAY = JSON.parse(k8s35dRaw) as Json;

/** The core #425 payload: the served fixture with the changed parts replaced by their new values. */
function k8s35dSummary(): Json {
  const s = structuredClone(SERVED);
  s.resolution_served.repos["kubernetes/kubernetes"] = structuredClone(
    OVERLAY.resolution_served.repos["kubernetes/kubernetes"],
  );
  s.judge.baseline_note = OVERLAY.judge.baseline_note;
  for (const [key, v] of Object.entries(OVERLAY.calibration.repos as Json)) {
    s.calibration.repos[key].status = v.status;
  }
  for (const [key, v] of Object.entries(OVERLAY.conformal.by_repo as Json)) {
    s.conformal.by_repo[key].status = v.status;
  }
  const b = JSON.parse(baselineRaw) as Json;
  s.current_llm_baseline = { judge_model: b.judge?.model, overall: b.overall, per_repo: {} };
  return s;
}

const wordingText = (): string =>
  document.querySelector('[data-testid="served-wording"]')?.textContent ?? "";
const servedText = (): string =>
  document.querySelector('[data-testid="resolution-served"]')?.textContent ?? "";

async function renderEval(summary: Json): Promise<string> {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(summary), { status: 200 })),
  );
  render(
    <MemoryRouter initialEntries={["/eval"]}>
      <Eval />
    </MemoryRouter>,
  );
  await waitFor(() => expect(document.body.textContent).toMatch(/Conformal Intervals/), {
    timeout: 4000,
  });
  return document.body.textContent ?? "";
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Eval page, served block (core #172)", () => {
  it("has no empty-column resolution table header, only a one-line retraction", async () => {
    const text = await renderEval(SERVED);
    expect(text).not.toContain("Resolution Predictor Results");
    expect(text).not.toContain("Improvement vs naive");
    expect(text).not.toContain("LightGBM MAE");
    expect(document.querySelector('[data-testid="retracted-metrics"]')?.textContent).toContain(
      "INVALIDATED",
    );
    expect(document.querySelector('[data-testid="resolution-served"]')).not.toBeNull();
  });

  it("uses the ADR-0064 wording, with the tail share taken from the data", async () => {
    const text = await renderEval(SERVED);
    const wording = document.querySelector('[data-testid="served-wording"]')?.textContent ?? "";
    expect(wording).toContain("The point estimate is a fixed median of past resolution times.");
    expect(wording).not.toMatch(/train(ing-window)?[- ]median/);
    expect(wording).toContain("did not beat it on the typical issue in either repository");
    expect(wording).toContain("(median absolute error)");
    expect(wording).toContain("marginally better on mean error (+2%)");
    expect(wording).toContain("almost entirely from the longest-resolving 20% of issues");
    expect(wording).toContain(
      "The k8s bucket classifier is a learned model used in production. The intervals carry a conformal adjustment.",
    );
    const tail = SERVED.resolution_served.repos["kubernetes/kubernetes"].learned_model_not_served
      .mae_gain_tail_share;
    expect(wording).toContain(`they carry ${(tail.share_of_total_gain * 100).toFixed(0)}% of that gain`);
    expect(tail.longest_resolving_fraction).toBe(0.2);
    expect(wording).toContain(`${tail.min_resolution_days.toFixed(0)}+ days`);
    expect(wording).not.toMatch(/ \./); // no stray space before a full stop
    for (const bad of ["undefined", "NaN", "[object"]) expect(text).not.toContain(bad);
  });

  it("section 5 shows the served vscode coverage, names the split, and no stale numbers", async () => {
    const text = await renderEval(SERVED);
    const vs = SERVED.conformal.by_repo["microsoft/vscode"];
    expect(vs.empirical_coverage).toBe(0.827);
    expect(text).toContain("82.7%");
    expect(text).toContain("[78.5%, 86.2%]");
    const basis = document.querySelector('[data-testid="vscode-interval-basis"]')?.textContent ?? "";
    expect(basis).toContain("chronological 40/60 split by created_at");
    expect(basis).toContain("246 issues");
    expect(basis).toContain("370 issues");
    for (const stale of ["74.6%", "74.1%", "68.3%", "[69.9%, 78.8%]", "Split sensitivity"]) {
      expect(text).not.toContain(stale);
    }
    // the served table names both splits
    const splits = document.querySelector('[data-testid="interval-splits"]')?.textContent ?? "";
    expect(splits).toContain("chronological 30/70");
    expect(splits).toContain("chronological 40/60");
  });

  it("shows one sign on the Q adjustment, whichever way it goes", async () => {
    const text = await renderEval(SERVED);
    expect(text).toContain("d-1.02h");
    expect(text).toContain("d+1.27h");
    expect(text).not.toContain("+-");
  });

  it("renders without console errors", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await renderEval(SERVED);
    expect(err).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("negative control: a malformed tail block drops the parenthetical, not the page", async () => {
    const broken = structuredClone(SERVED);
    broken.resolution_served.repos["kubernetes/kubernetes"].learned_model_not_served.mae_gain_tail_share =
      { share_of_total_gain: "x" };
    delete broken.resolution_served.repos["microsoft/vscode"].interval.split;
    const text = await renderEval(broken);
    const wording = document.querySelector('[data-testid="served-wording"]')?.textContent ?? "";
    expect(wording).toContain("almost entirely from the longest-resolving issues. The k8s bucket classifier");
    expect(text).not.toContain("Failed to load");
    for (const bad of ["undefined", "NaN", "[object"]) expect(text).not.toContain(bad);
  });
});

describe("Eval page, k8s served point from a newer window (core #425)", () => {
  it("never compares the learned error with the newer served error", async () => {
    await renderEval(k8s35dSummary());
    const wording = wordingText();
    expect(wording).not.toContain("+-");
    expect(wording).not.toContain("46%");
    expect(wording).toContain("compared with the previous point (3.04d), not the one served now");
    // 104.229d (previous point) against 102.0863d (learned), both from the older test.
    expect(wording).toContain("better than that point (+2%)");
  });

  it("prints no percentage when there is no same-window error to compare with", async () => {
    const summary = k8s35dSummary();
    delete summary.resolution_served.repos["kubernetes/kubernetes"].previous_served;
    await renderEval(summary);
    expect(wordingText()).not.toContain("+-");
    expect(wordingText()).not.toContain("%");
    expect(wordingText()).toContain("from a different, older test");
  });

  it("prints no percentage when the learned model is worse than the previous point", async () => {
    const summary = k8s35dSummary();
    summary.resolution_served.repos["kubernetes/kubernetes"].previous_served.mae_days = 50;
    await renderEval(summary);
    expect(wordingText()).not.toContain("+-");
    expect(wordingText()).not.toContain("%");
  });

  it("shows the served window, the non-comparable note and the coverage range", async () => {
    await renderEval(k8s35dSummary());
    const table = servedText();
    expect(table).toContain("35.10d");
    expect(table).toContain("qp4 validation (2023-2025), closed eligible issues");
    expect(table).toContain("Different, older test. Not comparable with the served errors.");
    expect(table).toContain("77.3% to 84.5% (nominal 80%)");
    expect(table).not.toContain("79.7%");
    expect(table).not.toContain("n=2095");
    expect(table).not.toContain("chronological 30/70");
    expect(table).toContain("chronological 40/60");
  });

  it("labels the judge baseline and the served or previous rows", async () => {
    const text = await renderEval(k8s35dSummary());
    expect(text).toContain("Committed CI baseline (not production):");
    expect(text).not.toContain("Current baseline:");
    expect(document.querySelector('[data-testid="baseline-note"]')?.textContent).toBe(
      OVERLAY.judge.baseline_note,
    );
    expect(text).toContain("vscode(previous, not served)");
    expect(text).toContain("k8s(served now)");
    expect(text).toContain("k8s(previous, not served)");
    expect(text).toContain("vscode(served now)");
    for (const bad of ["undefined", "NaN", "[object"]) expect(text).not.toContain(bad);
  });
});
