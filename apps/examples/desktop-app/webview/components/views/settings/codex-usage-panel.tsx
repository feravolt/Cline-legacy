"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import { desktopClient } from "@/lib/desktop-client";
import { useTranslation } from "@/lib/i18n";
import { subscribeToProviderCatalogInvalidation } from "@/lib/provider-model-catalog";
import { cn } from "@/lib/utils";
import type { CodexUsage } from "../../../../sidecar/codex-usage";

const quotaColors = {
	healthy: "text-cline-ui-success-text",
	warning: "text-cline-ui-warning-text",
	critical: "text-cline-ui-error-text",
	unknown: "text-muted-foreground",
};

function quotaTone(remaining: number | null): keyof typeof quotaColors {
	if (remaining === null) return "unknown";
	if (remaining <= 10) return "critical";
	if (remaining <= 25) return "warning";
	return "healthy";
}

function formatPercent(remaining: number): string {
	return String(Number(remaining.toFixed(1)));
}

export function CodexUsagePanel({
	ring = false,
	isGenerating = false,
}: {
	ring?: boolean;
	isGenerating?: boolean;
}) {
	const t = useTranslation();
	const wasGenerating = useRef(isGenerating);
	const [revision, setRevision] = useState(0);
	const [result, setResult] = useState<CodexUsage | null>(null);
	const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null);
	const [status, setStatus] = useState<"loading" | "ready" | "error">(
		"loading",
	);
	const refresh = useCallback(() => {
		setStatus("loading");
		setRevision((value) => value + 1);
	}, []);

	useEffect(() => {
		const unsubscribe = subscribeToProviderCatalogInvalidation(() => {
			setResult(null);
			setLastCheckedAt(null);
			refresh();
		});
		const timer = window.setInterval(refresh, 60_000);
		return () => {
			unsubscribe();
			window.clearInterval(timer);
		};
	}, [refresh]);

	useEffect(() => {
		if (ring && wasGenerating.current && !isGenerating) {
			refresh();
		}
		wasGenerating.current = isGenerating;
	}, [ring, isGenerating, refresh]);

	useEffect(() => {
		let active = true;
		void desktopClient
			.invoke<CodexUsage | null>("get_codex_usage")
			.then((usage) => {
				if (!active) return;
				setResult(usage);
				setLastCheckedAt(Date.now());
				setStatus("ready");
			})
			.catch(() => {
				if (!active) return;
				setResult(null);
				setLastCheckedAt(null);
				setStatus("error");
			});
		return () => {
			active = false;
		};
	}, [revision]);

	const windows =
		result?.limits.find((limit) => limit.kind === "subscription")?.windows ?? [];
	const remaining = windows.length
		? 100 - Math.max(...windows.map((window) => window.usedPercent))
		: null;
	const tone = quotaTone(remaining);
	const title = t("Codex account quota");
	const label =
		remaining === null
			? title
			: `${title}: ${t("{percent}% remaining", { percent: formatPercent(remaining) })}`;
	const details = (
		<div className="space-y-3 text-sm" aria-busy={status === "loading"}>
			<div className="flex items-center justify-between gap-2">
				<span className="font-medium">{title}</span>
				<Button
					size="sm"
					variant="ghost"
					disabled={status === "loading"}
					onClick={refresh}
				>
					{t("Refresh")}
				</Button>
			</div>
			{status === "loading" && !result && (
				<p role="status">{t("Loading subscription limits...")}</p>
			)}
			{status === "error" && (
				<p role="status">{t("Could not load Codex subscription limits.")}</p>
			)}
			{status === "ready" && !result && (
				<p role="status">{t("Sign in to ChatGPT in Providers to see Codex limits.")}</p>
			)}
			{status === "ready" && result?.limits.length === 0 && (
				<p role="status">{t("No Codex limits reported for this account.")}</p>
			)}
			{result &&
				result.limits.length > 0 &&
				lastCheckedAt !== null && (
					<p className="text-xs text-muted-foreground">
						{t("Last checked: {time}", {
							time: new Date(lastCheckedAt).toLocaleTimeString(),
						})}
					</p>
				)}
			{result?.limits.map((limit, group) => (
					<div key={group} className="space-y-2">
						{limit.kind === "additional" && (
							<p className="font-medium">{limit.label || t("Additional limit")}</p>
						)}
						{limit.windows.map((window, index) => {
							const hours = (window.windowSeconds ?? 0) / 3600;
							const duration =
								hours > 0
									? t("{hours} h window").replace(
											"{hours}",
											String(Number(hours.toFixed(2))),
										)
									: t(index === 0 ? "Primary window" : "Secondary window");
							const remaining = 100 - window.usedPercent;
							return (
								<div key={index}>
									<p className="flex items-baseline justify-between gap-2">
										<span>{duration}</span>{" "}
									<span
										className={cn("font-medium tabular-nums", quotaColors[quotaTone(remaining)])}
									>
										{t("{percent}% remaining", {
											percent: formatPercent(remaining),
										})}
										</span>
									</p>
									<div
										className="my-1.5 h-1.5 overflow-hidden rounded-full bg-muted-foreground/15"
										role="progressbar"
										aria-label={duration}
										aria-valuenow={remaining}
									>
									<div
										className={cn(
											"h-full rounded-full bg-current motion-safe:transition-[width,color]",
											quotaColors[quotaTone(remaining)],
										)}
										style={{ width: `${remaining}%` }}
									/>
									</div>
									{window.resetsAt && (
										<p className="text-xs text-muted-foreground">
											{t("Resets {time}").replace(
												"{time}",
												new Date(window.resetsAt * 1000).toLocaleString(),
											)}
										</p>
									)}
								</div>
							);
						})}
					</div>
				))}
		</div>
	);
	if (!ring) {
		return <div className="mt-3 rounded-lg border px-4 py-3">{details}</div>;
	}

	return (
		<Popover
			onOpenChange={(open) => {
				if (open) refresh();
			}}
		>
			<PopoverTrigger asChild>
				<Button
					id="codex-quota"
					data-quota-tone={tone}
					aria-label={label}
					title={label}
					className={cn(
						"rounded-full border border-current/20 bg-current/5 hover:bg-current/10 hover:text-current data-[state=open]:bg-current/10",
						quotaColors[tone],
					)}
					size="xs"
					type="button"
					variant="text"
				>
					<svg aria-hidden="true" className="size-3.5 -rotate-90" viewBox="0 0 20 20">
						<circle
							cx="10" cy="10" r="8" fill="none"
							stroke="currentColor" strokeWidth="2.5" opacity="0.25"
						/>
						{remaining !== null && remaining > 0 && (
							<circle
								cx="10" cy="10" r="8" fill="none"
								stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"
								pathLength="100" strokeDasharray={`${remaining} 100`}
							/>
						)}
					</svg>
					<span aria-hidden="true" className="text-[11px] group-data-[compact]/composer:hidden">
						Codex
					</span>
					<span aria-hidden="true" className="text-[11px] tabular-nums">
						{remaining === null ? "—" : `${formatPercent(remaining)}%`}
					</span>
				</Button>
			</PopoverTrigger>
			<PopoverContent
				align="end"
				side="top"
				sideOffset={8}
				className="max-h-[min(24rem,70vh)] w-72 overflow-auto"
			>
				{details}
			</PopoverContent>
		</Popover>
	);
}
