const { rmSync } = require("node:fs");
const { dirname, join } = require("node:path");

const startupFlag = "--start-in-tray";
const shortcutName = "Cline Desktop Legacy (autostart).lnk";

function loginShortcut(shell, directory, executable, icon) {
	const path = join(directory, shortcutName);
	return {
		enabled() {
			try {
				const link = shell.readShortcutLink(path);
				return (
					link.target.toLowerCase() === executable.toLowerCase() &&
					link.args === startupFlag
				);
			} catch {
				return false;
			}
		},
		set(enabled) {
			if (!enabled) {
				rmSync(path, { force: true });
				return;
			}
			if (!shell.writeShortcutLink(path, "create", {
				target: executable,
				args: startupFlag,
				cwd: dirname(executable),
				icon,
				iconIndex: 0,
			})) throw new Error("Could not create the Windows Startup shortcut");
		},
	};
}

module.exports = { loginShortcut, startupFlag };