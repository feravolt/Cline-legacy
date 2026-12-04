import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import {
	getLegacyAgentShell,
	getLegacyShellSettings,
	setLegacyShellPreference,
} from "../../../../sdk/packages/core/src/services/legacy-shell.ts";
import { getShellInvocation } from "../../../../sdk/packages/shared/src/parse/shell.ts";

function runCommand(shell: string, command: string, cwd: string): string {
	const invocation = getShellInvocation(shell, command);
	const result = spawnSync(invocation.executable, invocation.args, {
		cwd,
		input: invocation.input,
		encoding: "utf8",
		windowsHide: true,
		windowsVerbatimArguments: invocation.windowsVerbatimArguments,
		timeout: 10_000,
	});
	assert.equal(result.error, undefined);
	assert.equal(result.status, 0, result.stderr);
	return result.stdout.trim();
}

test("Legacy settings persist and select the shell used for commands", { skip: process.platform !== "win32" }, (t) => {
	const root = mkdtempSync(join(tmpdir(), "cline-legacy-shell-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const env = {
		CLINE_DATA_DIR: join(root, "profile", "data"),
		CLINE_LEGACY_RUNTIME_ROOT: root,
		ProgramFiles: root,
		SystemRoot: process.env.SystemRoot,
		PATH: ".;relative;C:relative",
	};
	assert.equal(getLegacyAgentShell({ ...env, CLINE_LEGACY_RUNTIME_ROOT: "" }), undefined);
	assert.deepEqual(getLegacyShellSettings(env), {
		selected: "powershell", available: ["powershell", "cmd"],
	});
	assert.equal(getLegacyShellSettings({ ...env, CLINE_LEGACY_SHELL: "CMD" }).selected, "cmd");
	assert.throws(() => setLegacyShellPreference("pwsh", env), /unavailable/);
	assert.throws(() => setLegacyShellPreference("something.exe", env), /unavailable/);

	function checkCommand(shellName: string, command: string) {
		const shell = getLegacyAgentShell(env);
		assert.ok(shell);
		assert.equal(basename(shell), shellName);
		assert.equal(runCommand(shell, command, root), "shell-ok");
	}

	checkCommand("powershell.exe", "Write-Output 'shell-ok'");
	assert.equal(setLegacyShellPreference("cmd", env).selected, "cmd");
	assert.equal(getLegacyShellSettings({ ...env }).selected, "cmd");
	checkCommand("cmd.exe", "echo shell-ok");

	const dir = join(root, "PowerShell", "7");
	mkdirSync(dir, { recursive: true });
	const pwsh = join(dir, "pwsh.exe");
	// Test discovery and fallback without installing or running a different PowerShell.
	writeFileSync(pwsh, "");
	assert.equal(setLegacyShellPreference("pwsh", env).selected, "pwsh");
	assert.equal(getLegacyAgentShell(env), pwsh);
	assert.equal(getLegacyAgentShell({ ...env, ProgramFiles: "", PATH: `"${dir}"` }), pwsh);
	rmSync(pwsh);
	assert.equal(getLegacyShellSettings(env).selected, "pwsh");
	checkCommand("powershell.exe", "Write-Output 'shell-ok'");
	setLegacyShellPreference("powershell", { ...env, CLINE_LEGACY_SHELL: "cmd" });
	assert.deepEqual(readdirSync(env.CLINE_DATA_DIR), ["legacy-shell.txt"]);
	assert.equal(getLegacyShellSettings({ ...env, CLINE_LEGACY_SHELL: "cmd" }).selected, "powershell");
});

test("Legacy executes a command in PowerShell 7 when installed", { skip: process.platform !== "win32" }, (t) => {
	const root = mkdtempSync(join(tmpdir(), "cline-legacy-shell-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const env = {
		...process.env,
		CLINE_DATA_DIR: root,
		CLINE_LEGACY_RUNTIME_ROOT: root,
	};
	if (!getLegacyShellSettings(env).available.includes("pwsh")) {
		t.skip("pwsh.exe is not installed");
		return;
	}
	setLegacyShellPreference("pwsh", env);
	const shell = getLegacyAgentShell(env);
	assert.ok(shell);
	assert.equal(basename(shell), "pwsh.exe");
	assert.equal(runCommand(shell, "$PSVersionTable.PSEdition", root), "Core");
});