"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { desktopClient, isLegacyDesktopAvailable } from "@/lib/desktop-client";
import { useTranslation } from "@/lib/i18n";

export function LegacyPasswordSettingsRow() {
	const t = useTranslation();
	const [visible, setVisible] = useState(false);
	const [configured, setConfigured] = useState<boolean>();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState(false);

	useEffect(() => {
		if (!isLegacyDesktopAvailable()) return;
		setVisible(true);
		const refresh = () => {
			void desktopClient.invoke<boolean>("get_launch_password_status").then(
				(value) => { setConfigured(value); setError(false); },
				() => setError(true),
			);
		};
		refresh();
		window.addEventListener("focus", refresh);
		return () => window.removeEventListener("focus", refresh);
	}, []);

	if (!visible) return null;

	async function edit(remove: boolean) {
		setBusy(true);
		setError(false);
		try {
			setConfigured(await desktopClient.invoke<boolean>("open_launch_password_settings", { remove }));
		} catch {
			setError(true);
		} finally {
			setBusy(false);
		}
	}

	return (
		<div className="flex items-center justify-between gap-5 border-b py-4 max-[720px]:flex-col max-[720px]:items-stretch">
			<div className="flex flex-col gap-1">
				<p className="text-base font-semibold text-foreground">{t("Launch password")}</p>
				<p className="text-sm text-muted-foreground">
					{t("Ask for a password before opening Cline after a full quit. This does not encrypt your profile.")}
				</p>
				{error && <p role="alert" className="text-sm text-destructive">{t("Could not manage the launch password.")}</p>}
			</div>
			<div className="flex flex-wrap gap-2">
				<Button data-legacy-password-settings type="button" variant="outline" disabled={busy || configured === undefined} onClick={() => void edit(false)}>
					{t(configured ? "Change launch password" : "Set launch password")}
				</Button>
				{configured && <Button type="button" variant="outline" disabled={busy} onClick={() => void edit(true)}>{t("Remove launch password")}</Button>}
			</div>
		</div>
	);
}