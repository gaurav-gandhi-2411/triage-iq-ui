// The panel must not claim a calibration the served model lacks (the vscode classifier serves plain
// softmax scores) and must show long component names, such as the coming sig/* labels, in full.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { UnderTheHood } from "./UnderTheHood";

const LONG_LABEL = "sig/contributor-experience";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("shows long component names uncut and claims no temperature calibration", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
  const top3 = [{ label: LONG_LABEL, confidence: 0.6 }];
  const { container } = render(
    <UnderTheHood classifierTop3={top3} similarIssues={[]} resolutionLower={1} resolutionUpper={2} llmStatus="ok" />,
  );
  fireEvent.click(screen.getByRole("button", { name: /under the hood/i }));
  await screen.findByText(/baseline unavailable/);
  expect(container.textContent).toContain("TF-IDF + logistic regression");
  expect(container.textContent).not.toMatch(/temperature|calibrated|true frequencies/i);
  // jsdom has no layout, so check the class that did the cutting.
  expect(screen.getByText(LONG_LABEL).className).not.toContain("truncate");
});
