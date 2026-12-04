"use client";

import type { LegacyShellSettings } from "@cline/core";
import { useEffect, useState } from "react";
import { desktopClient, isLegacyDesktopAvailable } from "@/lib/desktop-client";
import { useTranslation } from "@/lib/i18n";

const options = [
	["pwsh", "PowerShell 7 (Windows 10/11)"],
	["powershell", "Windows PowerShell (Windows 7/8/8.1)"],
	["cmd", "Command Prompt (CMD)"],
] as const;

export function LegacyShellSettingsRow() {
	const t = useTranslation();
	const [visible, setVisible] = useState(false);
	const [settings, setSettings] = useState<LegacyShellSettings>();
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState("");
	useEffect(() => {
		if (!isLegacyDesktopAvailable()) return;
		setVisible(true);
		const controller = new AbortController();
		void desktopClient
			.invoke<LegacyShellSettings>("get_legacy_shell", undefined, {
				signal: controller.signal,
			})
			.then((result) => {
				if (!controller.signal.aborted) setSettings(result);
			})
			.catch(() => {
				if (!controller.signal.aborted) {
					setError("Could not load the command shell setting.");
				}
			});
		return () => controller.abort();
	}, []);
	if (!visible) return null;

	async function save(shell: string) {
		setSaving(true);
		setError("");
		try {
			setSettings(
				await desktopClient.invoke<LegacyShellSettings>("set_legacy_shell", {
					shell,
				}),
			);
		} catch {
			setError("Could not save the command shell setting.");
		} finally {
			setSaving(false);
		}
	}
	const selected = settings?.selected ?? "powershell";
	return (
		<div className="flex items-center justify-between gap-5 border-b py-4 max-[720px]:flex-col max-[720px]:items-stretch">
			<div className="flex flex-col gap-1">
				<label
					htmlFor="legacy-command-shell"
					className="text-base font-semibold text-foreground"
				>
					{t("Agent command shell")}
				</label>
				<p
					id="legacy-command-shell-help"
					className="text-sm text-muted-foreground"
				>
					{t("Used for local agent commands in new chats. No restart required.")}
				</p>
				{settings && !settings.available.includes("pwsh") && (
					<p className="text-sm text-muted-foreground">
						{t(
							selected === "pwsh"
								? "PowerShell 7 was not found. New chats will use Windows PowerShell."
								: "PowerShell 7 requires a separate installation.",
						)}
					</p>
				)}
				{error && (
					<p role="alert" className="text-sm text-destructive">
						{t(error)}
					</p>
				)}
			</div>
			<select
				id="legacy-command-shell"
				aria-describedby="legacy-command-shell-help"
				className="h-9 rounded-md border bg-background px-3 text-sm"
				disabled={!settings || saving}
				value={selected}
				onChange={(event) => void save(event.target.value)}
			>
				{options.map(([id, label]) => (
					<option
						key={id}
						value={id}
						disabled={!!settings && !settings.available.includes(id)}
					>
						{t(label)}
					</option>
				))}
			</select>
		</div>
	);
}