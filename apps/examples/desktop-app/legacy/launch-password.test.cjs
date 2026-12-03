const assert = require("node:assert/strict");
const { mkdtemp, readdir, readFile, rm, writeFile } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");
const { matchesPassword, readPassword, writePassword } = require("./launch-password.cjs");

test("launch password is salted, replaceable, and fails closed on corruption", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "cline-launch-password-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const path = join(dir, "password.json");
	const first = "первый пароль";
	const next = "новый пароль";
	assert.equal(await readPassword(path), null);
	await assert.rejects(writePassword(path, "short"));
	const initial = await writePassword(path, first);
	assert.equal(await matchesPassword(await readPassword(path), first), true);
	assert.ok(!(await readFile(path, "utf8")).includes(first));
	const replacement = await writePassword(path, next);
	assert.notEqual(replacement.salt, initial.salt);
	assert.equal(await matchesPassword(await readPassword(path), first), false);
	assert.equal(await matchesPassword(await readPassword(path), next), true);
	assert.deepEqual(await readdir(dir), ["password.json"]);
	await writeFile(path, '{"version":1,"salt":"invalid","hash":"invalid"}');
	await assert.rejects(readPassword(path), /Invalid launch password file/);
});