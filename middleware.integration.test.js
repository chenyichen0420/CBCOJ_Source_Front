const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('./db');
const { getUserByCookie, getUserPermissions } = require('./auth');

const enabled = process.env.CBCOJ_MIDDLEWARE_TESTS === '1';

test('account middleware handles health and read-only invalid-credential queries', {
	skip: enabled ? false : 'set CBCOJ_MIDDLEWARE_TESTS=1 to connect to the configured account middleware',
}, async () => {
	const connection = db.getAccount();
	try {
		const health = await connection.send('O', Buffer.alloc(0));
		assert.equal(health.command, 'Y');

		const invalidCookie = `cbc-unit-test-invalid-${process.pid}-${Date.now()}`;
		assert.equal(await getUserByCookie(invalidCookie), null);

		const missingUserPermissions = await getUserPermissions(-1);
		assert.ok(Object.values(missingUserPermissions).every(value => value === false));
	} finally {
		connection.close();
	}
});
