// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { invalidateProviderCatalogCache } from "@/lib/provider-model-catalog";
import { CodexUsagePanel } from "./codex-usage-panel";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/lib/desktop-client", () => ({ desktopClient: { invoke } }));

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
	Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
	invoke.mockReset();
	host = document.createElement("div");
	document.body.append(host);
	root = createRoot(host);
});

afterEach(async () => {
	await act(async () => root.unmount());
	vi.useRealTimers();
	host.remove();
});

it("shows the lowest shared quota, lists additional limits separately, and clears on disconnect", async () => {
	invoke.mockResolvedValue({
		limits: [
			{
				kind: "subscription",
				windows: [
					{ usedPercent: 12, windowSeconds: 18000 },
					{ usedPercent: 60, windowSeconds: 604800, resetsAt: 1796200000 },
				],
			},
			{ kind: "additional", label: "Extra model", windows: [{ usedPercent: 95 }] },
		],
	});
	await act(async () => root.render(<CodexUsagePanel ring />));
	const trigger = host.querySelector("button")!;
	expect(trigger.textContent).toBe("Codex40%");
	expect(trigger.getAttribute("aria-label")).toContain("40% remaining");
	expect(invoke).toHaveBeenCalledWith("get_codex_usage");
	await act(async () => trigger.click());
	const details = document.querySelector('[data-slot="popover-content"]');
	expect(details?.textContent).toContain("5 h window 88% remaining");
	expect(details?.textContent).toContain("168 h window 40% remaining");
	expect(details?.textContent).toContain("Extra model");
	expect(details?.textContent).toContain("5% remaining");
	expect(details?.textContent).toContain("Last checked: ");
	expect(details?.textContent).toContain("Resets ");
	invoke.mockResolvedValue(null);
	await act(async () => invalidateProviderCatalogCache());
	expect(trigger.textContent).toBe("Codex—");
	expect(details?.textContent).toContain("Sign in to ChatGPT");
});

it("updates the displayed quota and color when a generation ends and on the polling interval", async () => {
	vi.useFakeTimers();
	invoke.mockResolvedValueOnce({
		limits: [{ kind: "subscription", windows: [{ usedPercent: 0.2 }] }],
	});
	await act(async () => root.render(<CodexUsagePanel ring />));
	const trigger = host.querySelector("button")!;
	expect(trigger.textContent).toBe("Codex99.8%");
	expect(trigger.dataset.quotaTone).toBe("healthy");
	expect(trigger.classList.contains("text-cline-ui-success-text")).toBe(true);
	await act(async () => root.render(<CodexUsagePanel ring isGenerating />));
	expect(invoke).toHaveBeenCalledTimes(1);
	invoke.mockResolvedValueOnce({
		limits: [{ kind: "subscription", windows: [{ usedPercent: 75 }] }],
	});
	await act(async () => root.render(<CodexUsagePanel ring />));
	expect(invoke).toHaveBeenCalledTimes(2);
	expect(trigger.textContent).toBe("Codex25%");
	expect(trigger.dataset.quotaTone).toBe("warning");
	expect(trigger.classList.contains("text-cline-ui-warning-text")).toBe(true);
	invoke.mockResolvedValueOnce({
		limits: [{ kind: "subscription", windows: [{ usedPercent: 90 }] }],
	});
	await act(async () => vi.advanceTimersByTimeAsync(60_000));
	expect(invoke).toHaveBeenCalledTimes(3);
	expect(trigger.textContent).toBe("Codex10%");
	expect(trigger.dataset.quotaTone).toBe("critical");
	expect(trigger.classList.contains("text-cline-ui-error-text")).toBe(true);
});

it("does not show an additional limit as shared quota when the shared windows are absent", async () => {
	invoke.mockResolvedValue({
		limits: [{ kind: "additional", windows: [{ usedPercent: 1 }] }],
	});
	await act(async () => root.render(<CodexUsagePanel ring />));
	const trigger = host.querySelector("button")!;
	expect(trigger.textContent).toBe("Codex—");
	expect(trigger.dataset.quotaTone).toBe("unknown");
	await act(async () => trigger.click());
	expect(document.body.textContent).toContain("Additional limit");
	expect(document.body.textContent).toContain("99% remaining");
});

it("does not confuse an exhausted quota with a request error", async () => {
	invoke.mockResolvedValueOnce({
		limits: [{ kind: "subscription", windows: [{ usedPercent: 100 }] }],
	});
	await act(async () => root.render(<CodexUsagePanel ring />));
	const trigger = host.querySelector("button")!;
	expect(trigger.textContent).toBe("Codex0%");
	invoke.mockRejectedValue(new Error("offline"));
	await act(async () => trigger.click());
	expect(trigger.textContent).toBe("Codex—");
	expect(document.body.textContent).toContain("Could not load Codex subscription limits.");
});