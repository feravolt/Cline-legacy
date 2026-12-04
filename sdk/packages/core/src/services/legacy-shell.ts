import { randomUUID } from "node:crypto";
import {
	mkdirSync,
	readFileSync,
	renameSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { win32 } from "node:path";

const shellIds = ["pwsh", "powershell", "cmd"] as const;
type LegacyShellId = (typeof shellIds)[number];

export interface LegacyShellSettings {
	selected: LegacyShellId;
	available: LegacyShellId[];
}

function preferencePath(env: NodeJS.ProcessEnv): string | undefined {
	const data = env.CLINE_DATA_DIR;
	if (
		process.platform === "win32" &&
		env.CLINE_LEGACY_RUNTIME_ROOT &&
		data &&
		win32.isAbsolute(data)
	) {
		return win32.join(data, "legacy-shell.txt");
	}
	return undefined;
}

function isShellId(value: unknown): value is LegacyShellId {
	return value === "pwsh" || value === "powershell" || value === "cmd";
}

function findPwsh(env: NodeJS.ProcessEnv): string | undefined {
	const programFiles = env.ProgramW6432 || env.ProgramFiles;
	const directories = [
		programFiles ? win32.join(programFiles, "PowerShell", "7") : "",
		...(env.PATH ?? "")
			.split(";")
			.map((part) => part.trim().replace(/^"(.*)"$/, "$1")),
	];
	// Do not look for a shell executable in the chat workspace or relative PATH entries.
	for (const directory of directories) {
		if (!/^(?:[a-z]:[\\/]|\\\\)/i.test(directory)) continue;
		const executable = win32.join(directory, "pwsh.exe");
		try {
			if (statSync(executable, { throwIfNoEntry: false })?.isFile()) {
				return executable;
			}
		} catch {
			// An inaccessible PATH entry does not make the other shells unavailable.
		}
	}
	return undefined;
}

function readSelection(path: string, env: NodeJS.ProcessEnv): LegacyShellId {
	try {
		const value = readFileSync(path, "utf8").trim();
		if (isShellId(value)) return value;
	} catch (error) {
		if (
			!(error instanceof Error) ||
			!("code" in error) ||
			error.code !== "ENOENT"
		) {
			throw error;
		}
	}
	return env.CLINE_LEGACY_SHELL?.toLowerCase() === "cmd" ? "cmd" : "powershell";
}

export function getLegacyShellSettings(env = process.env): LegacyShellSettings {
	const path = preferencePath(env);
	if (!path) throw new Error("Legacy shell settings are unavailable");
	return {
		selected: readSelection(path, env),
		available: findPwsh(env) ? [...shellIds] : ["powershell", "cmd"],
	};
}

export function setLegacyShellPreference(
	value: unknown,
	env = process.env,
): LegacyShellSettings {
	const path = preferencePath(env);
	if (!path) throw new Error("Legacy shell settings are unavailable");
	const settings = getLegacyShellSettings(env);
	if (!isShellId(value) || !settings.available.includes(value)) {
		throw new Error("The selected shell is unavailable");
	}
	const temporary = `${path}.${randomUUID()}.tmp`;
	mkdirSync(win32.dirname(path), { recursive: true });
	try {
		writeFileSync(temporary, `${value}\n`, { flag: "wx" });
		renameSync(temporary, path);
	} finally {
		rmSync(temporary, { force: true });
	}
	return { ...settings, selected: value };
}

export function getLegacyAgentShell(env = process.env): string | undefined {
	const path = preferencePath(env);
	if (!path) return undefined;
	const selected = readSelection(path, env);
	const system = win32.join(env.SystemRoot || "C:\\Windows", "System32");
	if (selected === "cmd") return win32.join(system, "cmd.exe");
	const windowsPowerShell = win32.join(
		system,
		"WindowsPowerShell",
		"v1.0",
		"powershell.exe",
	);
	return selected === "pwsh"
		? (findPwsh(env) ?? windowsPowerShell)
		: windowsPowerShell;
}