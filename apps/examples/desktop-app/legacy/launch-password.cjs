const { randomBytes, scrypt, timingSafeEqual } = require("node:crypto");
const { readFile, rename, rm, writeFile } = require("node:fs/promises");
const { promisify } = require("node:util");

const derive = promisify(scrypt);
const options = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const validInput = (value) =>
	typeof value === "string" && value.length <= 256;

async function readPassword(path) {
	let text;
	try {
		text = await readFile(path, "utf8");
	} catch (error) {
		if (error.code === "ENOENT") return null;
		throw error;
	}
	const record = JSON.parse(text);
	if (
		record?.version !== 1 ||
		typeof record.salt !== "string" ||
		typeof record.hash !== "string" ||
		!/^[0-9a-f]{32}$/.test(record.salt) ||
		!/^[0-9a-f]{64}$/.test(record.hash)
	) {
		throw new Error("Invalid launch password file");
	}
	return record;
}

async function matchesPassword(record, input) {
	if (!record || !validInput(input)) return false;
	const result = await derive(input, Buffer.from(record.salt, "hex"), 32, options);
	return timingSafeEqual(result, Buffer.from(record.hash, "hex"));
}

async function writePassword(path, input) {
	if (!validInput(input) || input.length < 8 || !input.trim()) {
		throw new Error("Invalid new launch password");
	}
	const salt = randomBytes(16);
	const hash = await derive(input, salt, 32, options);
	const record = { version: 1, salt: salt.toString("hex"), hash: hash.toString("hex") };
	const temp = `${path}.${randomBytes(8).toString("hex")}.tmp`;
	try {
		await writeFile(temp, JSON.stringify(record), { flag: "wx", mode: 0o600 });
		await rename(temp, path);
	} finally {
		await rm(temp, { force: true });
	}
	return record;
}

module.exports = { matchesPassword, readPassword, writePassword };