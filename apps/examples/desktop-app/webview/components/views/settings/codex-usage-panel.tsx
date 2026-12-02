"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import { desktopClient } from "@/lib/desktop-client";
import { useTranslation } from "@/lib/i18n";
import { subscribeToProviderCatalogInvalidation } from "@/lib/provider-model-catalog";
import type { CodexUsage } from "../../../../sidecar/codex-usage";

export function CodexUsagePanel({ ring = false }: { ring?: boolean }) {
	const t = useTranslation();
	const [revision, setRevision] = useState(0);
	const [result, setResult] = useState<CodexUsage | null>(null);
	const [status, setStatus] = useState<"loading" | "ready" | "error">(
		"loading",
	);
	const refresh = () => setRevision((value) => value + 1);

	useEffect(() => {
		if (!ring) return;
		const unsubscribe = subscribeToProviderCatalogInvalidation(() => {
			setResult(null);
			setStatus("loading");
			setRevision((value) => value + 1);
		});
		const timer = window.setInterval(() => {
			setRevision((value) => value + 1);
		}, 60_000);
		return () => {
			unsubscribe();
			window.clearInterval(timer);
		};
	}, [ring]);

	useEffect(() => {
		let active = true;
		void desktopClient
			.invoke<CodexUsage | null>("get_codex_usage")
			.then((usage) => {
				if (!active) return;
				setResult(usage);
				setStatus("ready");
			})
			.catch(() => {
				if (!active) return;
				setResult(null);
				setStatus("error");
			});
		return () => {
			active = false;
		};
	}, [revision]);

	const details = (
		<div className="space-y-2 text-sm">
			<div className="flex items-center justify-between gap-2">
				<span className="font-medium">{t("Codex subscription limits")}</span>
				<Button
					size="sm"
					variant="ghost"
					disabled={status === "loading"}
					onClick={() => {
						setStatus("loading");
						refresh();
					}}
				>
					{t("Refresh")}
				</Button>
			</div>
			{status === "loading" && (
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
			{status === "ready" &&
				result?.limits.map((limit, group) => (
					<div key={group} className="space-y-2">
						{limit.label && <p className="font-medium">{limit.label}</p>}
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
									<p>
										{duration} ·{" "}
										{t("{percent}% remaining").replace(
											"{percent}",
											String(Number(remaining.toFixed(1))),
										)}
									</p>
									<progress
										className="w-full"
										aria-label={duration}
										value={remaining}
										max={100}
									/>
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

	const windows = result?.limits.flatMap((limit) => limit.windows) ?? [];
	const remaining = windows.length
		? Math.floor(100 - Math.max(...windows.map((window) => window.usedPercent)))
		: null;
	const title = t("Codex subscription limits");
	const label =
		remaining === null
			? title
			: `${title}: ${t("{percent}% remaining").replace("{percent}", String(remaining))}`;
	return (
		<Popover
			onOpenChange={(open) => {
				if (open) refresh();
			}}
		>
			<PopoverTrigger asChild>
				<Button
					aria-label={label}
					title={label}
					className="relative size-8 shrink-0 p-0 data-[state=open]:bg-surface-hover"
					size="icon-sm"
					type="button"
					variant="text"
				>
					<svg aria-hidden="true" className="absolute size-7" viewBox="0 0 28 28">
						<circle cx="14" cy="14" r="12" fill="none" stroke="currentColor" strokeWidth="2" opacity="0.22" />
						{remaining !== null && (
							<circle cx="14" cy="14" r="12" fill="none" stroke="currentColor" strokeWidth="2" pathLength="100" strokeDasharray={`${remaining} 100`} transform="rotate(-90 14 14)" />
						)}
					</svg>
					<span aria-hidden="true" className="text-[9px] tabular-nums">
						{remaining === null ? "—" : `${remaining}%`}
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
