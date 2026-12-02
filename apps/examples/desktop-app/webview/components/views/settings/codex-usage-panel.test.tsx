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
	host.remove();
});

it("shows the lowest remaining quota, lists every window, and clears on disconnect", async () => {
	invoke.mockResolvedValue({
		limits: [{ windows: [{ usedPercent: 12, windowSeconds: 18000 }, { usedPercent: 60, windowSeconds: 604800, resetsAt: 1796200000 }] }],
	});
	await act(async () => root.render(<CodexUsagePanel ring />));
	const trigger = host.querySelector("button")!;
	expect(trigger.textContent).toBe("40%");
	expect(trigger.getAttribute("aria-label")).toContain("40% remaining");
	expect(invoke).toHaveBeenCalledWith("get_codex_usage");
	await act(async () => trigger.click());
	const details = document.querySelector('[data-slot="popover-content"]');
	expect(details?.textContent).toContain("5 h window · 88% remaining");
	expect(details?.textContent).toContain("168 h window · 40% remaining");
	expect(details?.textContent).toContain("Resets ");
	invoke.mockResolvedValue(null);
	await act(async () => invalidateProviderCatalogCache());
	expect(trigger.textContent).toBe("—");
	expect(details?.textContent).toContain("Sign in to ChatGPT");
});

it("does not confuse an exhausted quota with a request error", async () => {
	invoke.mockResolvedValueOnce({ limits: [{ windows: [{ usedPercent: 100 }] }] });
	await act(async () => root.render(<CodexUsagePanel ring />));
	const trigger = host.querySelector("button")!;
	expect(trigger.textContent).toBe("0%");
	invoke.mockRejectedValue(new Error("offline"));
	await act(async () => trigger.click());
	expect(trigger.textContent).toBe("—");
	expect(document.body.textContent).toContain("Could not load Codex subscription limits.");
});