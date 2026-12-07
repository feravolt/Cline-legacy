const {
	app,
	BrowserWindow,
	dialog,
	ipcMain,
	Menu,
	nativeImage,
	net,
	protocol,
	shell,
	Tray,
} = require("electron");
const assert = require("node:assert/strict");
const { fork } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const { once } = require("node:events");
const { existsSync, mkdirSync, writeFileSync } = require("node:fs");
const { rm } = require("node:fs/promises");
const { createServer } = require("node:net");
const { dirname, join, resolve, sep } = require("node:path");
const { pathToFileURL } = require("node:url");
const { matchesPassword, readPassword, writePassword } = require("./launch-password.cjs");
const { loginShortcut, startupFlag } = require("./login-shortcut.cjs");

const startedAt = performance.now();
const timings = {};
const origin = "cline://desktop";
const webRoot = join(__dirname, "web");
const runtimeRoot = join(__dirname, "runtime");
const iconPath = join(__dirname, "icon.ico");
const stateRoot = join(app.getPath("appData"), "Cline Desktop Legacy");
const smokeFlag = process.argv.find((arg) => arg.startsWith("--smoke-test="));
const smokeOutput = smokeFlag?.slice("--smoke-test=".length);
const serialSmoke = Boolean(
	smokeOutput && process.argv.includes("--serial-startup"),
);
const profileSwitch = Boolean(
	smokeOutput && process.argv.includes("--profile-switch"),
);
const traySmoke = Boolean(smokeOutput && process.argv.includes("--tray-test"));
const launchSmoke = Boolean(smokeOutput && process.argv.includes("--launch-test"));
const startsInTray = process.argv.includes(startupFlag);
let backendEndpoint;
app.setPath(
	"userData",
	smokeOutput ? join(dirname(resolve(smokeOutput)), "profile") : stateRoot,
);
app.setAppUserModelId("bot.cline.app.legacy");
app.commandLine.appendSwitch("disk-cache-size", "33554432");
protocol.registerSchemesAsPrivileged([
	{
		scheme: "cline",
		privileges: {
			standard: true,
			secure: true,
			supportFetchAPI: true,
			corsEnabled: true,
			codeCache: true,
		},
	},
]);

let window;
let tray;
let backend;
let quitting = false;
let ready = false;
let pendingOpen = false;
let chatStartup;
let passwordPath;
let password;
let unlocked = false;
let passwordWindow;
let passwordMode;
let checkingPassword = false;
let retryAt = 0;
let login;

function reportFailure(error) {
	if (smokeOutput) {
		writeFileSync(smokeOutput, JSON.stringify({ error: error.message, timings }, null, 2));
	} else {
		dialog.showErrorBox("Cline Desktop Legacy", error.message);
	}
	app.quit();
}

async function openChat() {
	if (quitting) return;
	if (!ready) {
		pendingOpen = true;
		return;
	}
	if (password && !unlocked) {
		showPassword("unlock");
		return;
	}
	if (!chatStartup) chatStartup = startChat();
	else showWindow();
	await chatStartup;
}

function requestOpen() {
	void openChat().catch(reportFailure);
}

function showWindow() {
	if (!window || window.isDestroyed() || quitting) return;
	if (window.isMinimized()) window.restore();
	window.show();
	window.focus();
}

function setupTray() {
	try {
		const icon = nativeImage.createFromPath(iconPath);
		if (icon.isEmpty()) throw new Error("Missing Cline tray icon");
		tray = new Tray(icon);
		tray.setToolTip("Cline Desktop Legacy");
		updateTrayMenu();
		tray.on("click", requestOpen);
	} catch (error) {
		tray?.destroy();
		tray = undefined;
		console.warn("Could not create Cline tray:", error);
	}
}

function updateTrayMenu() {
	if (!tray || tray.isDestroyed()) return;
	tray.setContextMenu(Menu.buildFromTemplate([
		{ label: "Открыть Cline / Open", click: requestOpen },
		{ label: "Автозапуск в трей / Start at login", type: "checkbox", checked: login.enabled(), click: (item) => {
			try {
				login.set(item.checked);
			} catch (error) {
				dialog.showErrorBox("Cline Desktop Legacy", error.message);
			} finally {
				updateTrayMenu();
			}
		} },
		{ label: password ? "Изменить пароль запуска…" : "Установить пароль запуска…", click: () => showPassword(password ? "change" : "set") },
		{ label: "Снять пароль запуска…", enabled: Boolean(password), click: () => showPassword("remove") },
		{ type: "separator" },
		{ label: "Выход / Quit", click: () => app.quit() },
	]));
}

function showPassword(mode) {
	if (quitting) return;
	if (passwordWindow) {
		passwordWindow.show();
		passwordWindow.focus();
		return;
	}
	passwordMode = mode;
	const prompt = new BrowserWindow({
		width: 465, height: mode === "set" || mode === "change" ? 465 : 290,
		autoHideMenuBar: true, resizable: false, minimizable: false, icon: iconPath,
		webPreferences: {
			preload: join(__dirname, "password-preload.cjs"),
			sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false,
		},
	});
	passwordWindow = prompt;
	prompt.webContents.on("will-navigate", (event) => event.preventDefault());
	prompt.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
	prompt.once("closed", () => {
		passwordWindow = undefined;
		if (!window && !tray && !unlocked && !quitting) app.quit();
	});
	void prompt.loadFile(join(__dirname, "password.html"), { query: { mode } }).catch(reportFailure);
}

ipcMain.handle("cline:launch-password", async (event, values) => {
	const prompt = passwordWindow;
	const mode = passwordMode;
	if (
		quitting ||
		!prompt ||
		event.sender !== prompt.webContents ||
		!event.senderFrame ||
		event.senderFrame.parent ||
		event.senderFrame.url !== `${pathToFileURL(join(__dirname, "password.html")).href}?mode=${mode}`
	) return "error";
	if (checkingPassword || Date.now() < retryAt) return "wait";
	checkingPassword = true;
	try {
		if (mode !== "set" && !(await matchesPassword(password, values?.current))) {
			retryAt = Date.now() + 1250;
			return "invalid";
		}
		if (prompt.isDestroyed() || quitting) return "error";
		if (mode === "unlock") {
			unlocked = true;
			requestOpen();
		} else if (mode === "remove") {
			await rm(passwordPath);
			password = null;
			requestOpen();
		} else {
			const next = values?.next;
			if (typeof next !== "string" || next.length < 8 || next.length > 256 || !next.trim() || next !== values.repeat) return "invalidNew";
			password = await writePassword(passwordPath, next);
			if (chatStartup) unlocked = true;
		}
		updateTrayMenu();
		return "ok";
	} catch {
		return "error";
	} finally {
		checkingPassword = false;
	}
});

async function runTraySmokeTest() {
	assert.ok(tray, "Tray was not created");
	// A native tray handle alone does not prove that Explorer registered the icon.
	const deadline = Date.now() + 5000;
	let bounds = tray.getBounds();
	while (!bounds.width && Date.now() < deadline) {
		await new Promise((resolve) => setTimeout(resolve, 100));
		bounds = tray.getBounds();
	}
	assert.ok(
		bounds.width && bounds.height,
		"Explorer did not register the tray icon",
	);
	assert.ok(window.isVisible(), "Smoke window did not open");
	window.close();
	assert.ok(
		!window.isDestroyed() && !window.isVisible(),
		"Close did not hide the window",
	);
	tray.emit("click");
	assert.ok(window.isVisible(), "Tray activation did not restore the window");
	return { bounds, hidesOnClose: true, restoresOnClick: true };
}

async function runLaunchSmokeTest() {
	assert.ok(startsInTray && tray && !window && !backend && !passwordWindow);
	assert.equal(login.enabled(), false);
	try {
		login.set(true);
		assert.equal(login.enabled(), true);
	} finally {
		login.set(false);
	}
	assert.equal(login.enabled(), false);
	const secret = randomBytes(16).toString("hex");
	const replacement = randomBytes(16).toString("hex");
	async function submit(values) {
		const wc = passwordWindow.webContents;
		if (wc.isLoadingMainFrame()) await once(wc, "did-finish-load");
		return wc.executeJavaScript(`window.launchPassword.submit(${JSON.stringify(values)})`);
	}
	showPassword("set");
	assert.equal(await submit({ next: secret, repeat: "mismatch" }), "invalidNew");
	assert.equal(await submit({ next: secret, repeat: secret }), "ok");
	passwordWindow.destroy();
	showPassword("change");
	assert.equal(await submit({ current: secret, next: replacement, repeat: replacement }), "ok");
	passwordWindow.destroy();
	password = await readPassword(passwordPath);
	assert.equal(await matchesPassword(password, secret), false);
	tray.emit("click");
	assert.equal(passwordMode, "unlock");
	assert.equal(await submit({ current: secret }), "invalid");
	assert.equal(await submit({ current: replacement }), "wait");
	assert.ok(!window && !backend);
	passwordWindow.destroy();
	assert.ok(!window && !backend);
	await new Promise((resolve) => setTimeout(resolve, 1300));
	tray.emit("click");
	assert.equal(await submit({ current: replacement }), "ok");
	passwordWindow.destroy();
	await chatStartup;
	showPassword("remove");
	assert.equal(await submit({ current: replacement }), "ok");
	passwordWindow.destroy();
	assert.equal(await readPassword(passwordPath), null);
	const result = await runSmokeTest();
	const trayResult = await runTraySmokeTest();
	writeFileSync(smokeOutput, JSON.stringify({
		...result,
		tray: trayResult,
		launch: { shortcut: true, trayOnly: true, password: true },
	}, null, 2));
	app.quit();
}

function isAppUrl(rawUrl) {
	try {
		const url = new URL(rawUrl);
		return (
			url.protocol === "cline:" &&
			url.host === "desktop" &&
			!url.username &&
			!url.password
		);
	} catch {
		return false;
	}
}

function openExternal(rawUrl) {
	const url = new URL(rawUrl);
	if (!["https:", "http:", "mailto:"].includes(url.protocol)) {
		throw new Error("Unsupported external URL");
	}
	return shell.openExternal(url.href);
}

function serveWeb(request) {
	if (!isAppUrl(request.url) || request.method !== "GET") {
		return new Response("Forbidden", { status: 403 });
	}
	try {
		const url = new URL(request.url);
		const path = decodeURIComponent(url.pathname);
		if (path.includes("\\") || path.includes("\0") || path.includes(":")) {
			return new Response("Forbidden", { status: 403 });
		}
		const candidate = resolve(webRoot, "." + path);
		if (candidate !== webRoot && !candidate.startsWith(webRoot + sep)) {
			return new Response("Forbidden", { status: 403 });
		}
		// Next's hashed assets have an exact filename. Let the asynchronous
		// file loader open it directly instead of first statting it on the UI path.
		if (path.startsWith("/_next/static/")) {
			return net.fetch(pathToFileURL(candidate).href).catch(
				() => new Response("Not found", { status: 404 }),
			);
		}
		const candidates = path.endsWith("/")
			? [join(candidate, "index.html"), candidate + ".html"]
			: [candidate, candidate + ".html", join(candidate, "index.html")];
		return (async () => {
			for (const file of candidates) {
				if (!existsSync(file)) continue;
				try {
					return await net.fetch(pathToFileURL(file).href);
				} catch {
					// Try the exported .html entry when the matching path is a directory.
				}
			}
			return new Response("Not found", { status: 404 });
		})();
	} catch {
		return new Response("Invalid URL", { status: 400 });
	}
}

function freeLoopbackPort() {
	return new Promise((resolvePort, reject) => {
		const server = createServer();
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const { port } = server.address();
			server.close((error) => (error ? reject(error) : resolvePort(port)));
		});
	});
}

async function startBackend() {
	const profile = app.getPath("userData");
	const documents = app.getPath("documents");
	const workspace =
		smokeOutput || !existsSync(documents)
			? join(profile, "workspace")
			: documents;
	mkdirSync(workspace, { recursive: true });
	const hubPort = smokeOutput
		? await freeLoopbackPort()
		: process.env.CLINE_LEGACY_HUB_PORT || "25473";
	const sidecar = fork(join(runtimeRoot, "sidecar", "index.mjs"), [], {
		execPath: process.execPath,
		cwd: runtimeRoot,
		execArgv: [],
		windowsHide: true,
		stdio: ["ignore", "ignore", "pipe", "ipc"],
		env: {
			...process.env,
			ELECTRON_RUN_AS_NODE: "1",
			CLINE_DIR: join(profile, "cline"),
			CLINE_DATA_DIR: join(profile, "cline", "data"),
			CLINE_HUB_DISCOVERY_PATH: join(profile, "hub-discovery.json"),
			CLINE_HUB_HOST: "127.0.0.1",
			CLINE_HUB_PORT: "",
			CLINE_LEGACY_HUB_PORT: String(hubPort),
			CLINE_HUB_PATHNAME: "/hub",
			CLINE_SIDECAR_HOST: "127.0.0.1",
			CLINE_LEGACY_APP_ORIGIN: origin,
			CLINE_LEGACY_APP_VERSION: app.getVersion(),
			CLINE_LEGACY_RUNTIME_ROOT: join(runtimeRoot, "legacy"),
			CLINE_PLUGIN_RUNTIME_DIR: join(runtimeRoot, "plugin-runtime"),
			CLINE_SIDECAR_TRUSTED_ORIGINS: origin,
			CLINE_DESKTOP_WORKSPACE_ROOT: workspace,
			CLINE_NO_AUTO_UPDATE: "1",
			NODE_COMPILE_CACHE: join(profile, "node-compile-cache"),
			UV_THREADPOOL_SIZE: "2",
		},
	});
	backend = sidecar;
	let stderr = "";
	sidecar.stderr.on("data", (data) => {
		stderr = (stderr + data).slice(-4096);
	});
	return new Promise((resolveReady, reject) => {
		const timer = setTimeout(() => {
			sidecar.kill();
			reject(new Error("The Cline backend did not start in 90 seconds."));
		}, 90_000);
		sidecar.once("error", (error) => {
			clearTimeout(timer);
			reject(error);
		});
		sidecar.once("exit", (code) => {
			clearTimeout(timer);
			const error = new Error(
				`Cline backend exited (${code}). ${stderr.trim()}`,
			);
			reject(error);
			if (window && !quitting && !smokeOutput) {
				dialog.showErrorBox("Cline Desktop Legacy", error.message);
				app.quit();
			}
		});
		sidecar.on("message", (message) => {
			if (message?.type !== "ready" || typeof message.wsEndpoint !== "string")
				return;
			clearTimeout(timer);
			resolveReady(message.wsEndpoint);
		});
	});
}

ipcMain.handle("cline:native", async (event, command, args) => {
	if (
		event.sender !== window?.webContents ||
		!event.senderFrame ||
		event.senderFrame.parent ||
		!isAppUrl(event.senderFrame.url)
	) {
		throw new Error("Invalid Cline window");
	}
	switch (command) {
		case "get_desktop_backend_endpoint":
			return backendEndpoint;
		case "pick_workspace_directory": {
			const { filePaths } = await dialog.showOpenDialog(window, {
				defaultPath:
					typeof args?.initialPath === "string" ? args.initialPath : undefined,
				properties: ["openDirectory"],
			});
			return filePaths[0] ?? null;
		}
		case "open_third_party_notices":
			return shell.openPath(join(__dirname, "THIRD_PARTY_NOTICES.txt"));
		case "open_external_url":
			return openExternal(args?.url);
		case "get_launch_password_status":
			return Boolean(password);
		case "open_launch_password_settings":
			if (args?.remove && !password) return Boolean(password);
			showPassword(password ? (args?.remove ? "remove" : "change") : "set");
			if (passwordWindow) await once(passwordWindow, "closed");
			return Boolean(password);
		case "relaunch_app":
			app.relaunch({ args: process.argv.slice(1).filter((arg) => arg !== startupFlag) });
			app.quit();
			return;
		case "quit_app":
			app.quit();
			return;
		default:
			throw new Error("Unsupported native command");
	}
});

async function runSmokeTest() {
	return window.webContents.executeJavaScript(`window.clineLegacy.invoke("get_desktop_backend_endpoint").then(endpoint => new Promise((resolve, reject) => {
		const socket = new WebSocket(endpoint);
		const timer = setTimeout(() => { socket.close(); reject(Error("Hub smoke test timed out")); }, 90000);
		const replies = new Map();
		const request = (id, command, args) => socket.send(JSON.stringify({ type: "command", id, command, args }));
		let started = false;
		socket.onerror = () => { clearTimeout(timer); reject(Error("Could not connect to backend")); };
		socket.onmessage = ({data}) => {
			const message = JSON.parse(data);
			if (message.event?.name === "hub_status") {
				if (message.event.payload.state === "failed") {
					clearTimeout(timer);
					socket.close();
					reject(Error(message.event.payload.error ?? "Hub startup failed"));
				}
				if (message.event.payload.state === "ready" && !started) {
					started = true;
					request("codexUsage", "get_codex_usage");
					request("version", "get_process_context");
					request("compaction", "get_compaction_settings");
					request("commandShell", "get_legacy_shell");
					request("models", "list_provider_models", { provider: "freellm" });
					request("byokCatalog", "list_provider_catalog");
				}
			}
			if (message.type !== "response") return;
			if (!message.ok) {
				clearTimeout(timer);
				socket.close();
				reject(Error(message.error));
				return;
			}
			replies.set(message.id, message.result);
			if (replies.size === 6) {
				clearTimeout(timer);
				socket.close();
				const freeProvider = replies.get("byokCatalog")?.providers?.find(
					(provider) => provider.id === "freellm",
				);
				resolve({
					title: document.title,
					language: document.documentElement.lang,
					sidecar: true,
					hub: true,
					renderer: Boolean(document.querySelector("main,button")),
					version: replies.get("version")?.appVersion,
					compaction: replies.get("compaction"),
					commandShell: replies.get("commandShell"),
					codexSignedOut: replies.get("codexUsage") === null,
					models: replies.get("models")?.models?.map(model => model.id),
					byokFreeModels: freeProvider?.modelList?.map((model) => model.id) ?? [],
					byokFreeModelNames: freeProvider?.modelList?.map((model) => model.name) ?? [],
				});
			}
		};
	}))`);
}

async function measureSettingsSwitch(webContents) {
	await webContents.executeJavaScript(`localStorage.setItem(
		"cline.code.onboarding.v1", JSON.stringify({ completedAt: new Date().toISOString() })
	)`);
	await window.loadURL(origin + "/");
	const withIntent = process.argv.includes("--settings-intent");
	return webContents.executeJavaScript(`(async () => {
		const selector = '[data-legacy-settings-button]';
		const deadline = performance.now() + 5000;
		let button;
		while (!(button = document.querySelector(selector)) && performance.now() < deadline) {
			await new Promise((resolve) => setTimeout(resolve, 25));
		}
		if (!button) return null;
		if (${withIntent}) {
			button.focus();
			await new Promise((resolve) => setTimeout(resolve, 300));
		}
		const started = performance.now();
		const frames = [];
		let previous = started;
		let mountedAt;
		const observer = new MutationObserver(() => {
			if (document.querySelector('.cline-settings-content')) {
				mountedAt = performance.now() - started;
				observer.disconnect();
			}
		});
		observer.observe(document.body, { childList: true, subtree: true });
		let frameId;
		function recordFrame() {
			const now = performance.now();
			frames.push(now - previous);
			previous = now;
			frameId = requestAnimationFrame(recordFrame);
		}
		frameId = requestAnimationFrame(recordFrame);
		button.click();
		await new Promise((resolve) => setTimeout(resolve, 1500));
		cancelAnimationFrame(frameId);
		observer.disconnect();
		return {
			withIntent: ${withIntent},
			mountedMs: mountedAt ?? null,
			frameCount: frames.length,
			over34ms: frames.filter((ms) => ms > 34).length,
			maxFrameMs: frames.length ? Math.max(...frames) : null,
		};
	})()`);
}

async function startChat() {
	backendEndpoint = startBackend().then((endpoint) => {
		timings.sidecarReady = performance.now() - startedAt;
		return endpoint;
	});
	// Observe early startup failures even when the renderer fails independently.
	void backendEndpoint.catch(() => {});
	if (serialSmoke) await backendEndpoint;
	window = new BrowserWindow({
		width: 1080,
		height: 700,
		minWidth: 640,
		minHeight: 440,
		show: !smokeOutput || traySmoke || launchSmoke,
		title: "Cline Desktop Legacy",
		autoHideMenuBar: true,
		icon: iconPath,
		webPreferences: {
			preload: join(__dirname, "preload.cjs"),
			sandbox: true,
			contextIsolation: true,
			nodeIntegration: false,
			spellcheck: false,
			backgroundThrottling: !profileSwitch,
			offscreen: profileSwitch,
		},
	});
	window.on("close", (event) => {
		if (quitting || !tray || tray.isDestroyed()) return;
		event.preventDefault();
		window.hide();
	});
	window.webContents.on("will-navigate", (event, url) => {
		if (!isAppUrl(url)) event.preventDefault();
	});
	window.webContents.on("will-attach-webview", (event) =>
		event.preventDefault(),
	);
	window.webContents.setWindowOpenHandler(({ url }) => {
		if (!isAppUrl(url)) void openExternal(url).catch(() => {});
		return { action: "deny" };
	});
	const pageLoaded = window.loadURL(origin + "/").then(() => {
		timings.pageLoaded = performance.now() - startedAt;
	});
	await Promise.all([pageLoaded, backendEndpoint]);
	if (smokeOutput && !launchSmoke) {
		const result = await runSmokeTest();
		timings.hubChecked = performance.now() - startedAt;
		const switchTiming = profileSwitch
			? await measureSettingsSwitch(window.webContents)
			: undefined;
		if (profileSwitch) {
			const controls = await window.webContents.executeJavaScript(`(async () => {
				const deadline = performance.now() + 10000;
				while (performance.now() < deadline) {
					const select = document.querySelector('#legacy-command-shell');
					const password = document.querySelector('[data-legacy-password-settings]');
					if (select && !select.disabled && password && !password.disabled) {
						return { shell: select.value, password: true };
					}
					await new Promise((resolve) => setTimeout(resolve, 50));
				}
				return null;
			})()`);
			assert.ok(controls?.shell && controls.password, "Legacy settings are missing or disabled");
			result.settingsControls = controls;
		}
		const trayResult = traySmoke ? await runTraySmokeTest() : undefined;
		writeFileSync(
			smokeOutput,
			JSON.stringify(
				{
					...result,
					timings,
					switchTiming,
					tray: trayResult,
					versions: process.versions,
				},
				null,
				2,
			),
		);
		app.quit();
	}
}

async function start() {
	protocol.handle("cline", serveWeb);
	timings.electronReady = performance.now() - startedAt;
	passwordPath = join(app.getPath("userData"), "launch-password.json");
	password = await readPassword(passwordPath);
	const startupFolder = smokeOutput
		? app.getPath("userData")
		: join(app.getPath("appData"), "Microsoft", "Windows", "Start Menu", "Programs", "Startup");
	login = loginShortcut(shell, startupFolder, process.execPath, iconPath);
	if (!smokeOutput || traySmoke || launchSmoke) setupTray();
	ready = true;
	if (launchSmoke) await runLaunchSmokeTest();
	else if (pendingOpen || !startsInTray || !tray) await openChat();
}

if (!app.requestSingleInstanceLock()) {
	app.quit();
} else {
	mkdirSync(app.getPath("userData"), { recursive: true });
	app.on("second-instance", (_event, argv) => {
		if (!argv.includes(startupFlag)) requestOpen();
	});
	app.on("before-quit", (event) => {
		if (quitting) return;
		quitting = true;
		if (!backend?.connected) return;
		event.preventDefault();
		const grace = setTimeout(() => {
			backend.kill();
			app.quit();
		}, 6_000);
		backend.once("exit", () => {
			clearTimeout(grace);
			app.quit();
		});
		backend.disconnect();
	});
	app.on("will-quit", () => tray?.destroy());
	app.on("window-all-closed", () => {
		if (!tray) app.quit();
	});
	app
		.whenReady()
		.then(start)
		.catch(reportFailure);
}
