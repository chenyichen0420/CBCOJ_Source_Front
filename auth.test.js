const test = require('node:test');
const assert = require('node:assert/strict');
const {
	requireLogin,
	requireLoginPage,
	requireAdmin,
	requireSuperAdmin,
	checkAdmin,
	currentNonce,
	verifyNonce,
	tryAcquireNonceSlot,
	SLOT_SECONDS,
	ALLOWED_PAST_SLOTS,
} = require('./auth');

function responseRecorder() {
	return {
		statusCode: 200,
		body: null,
		redirectUrl: null,
		status(code) {
			this.statusCode = code;
			return this;
		},
		json(body) {
			this.body = body;
			return this;
		},
		redirect(url) {
			this.redirectUrl = url;
			return this;
		},
	};
}

test('login middleware denies anonymous requests and passes authenticated users', async () => {
	const denied = responseRecorder();
	await requireLogin({}, denied, () => assert.fail('anonymous request should not continue'));
	assert.equal(denied.statusCode, 401);
	assert.equal(denied.body.status, 'N');

	let nextCalled = false;
	await requireLogin({ user: { id: 1 } }, responseRecorder(), () => { nextCalled = true; });
	assert.equal(nextCalled, true);
});

test('page login middleware redirects with the requested path and allows logged-in users', async () => {
	const response = responseRecorder();
	await requireLoginPage({ originalUrl: '/settings?tab=profile' }, response, () => assert.fail());
	assert.equal(response.redirectUrl, '/login?next=%2Fsettings%3Ftab%3Dprofile');

	let nextCalled = false;
	await requireLoginPage({ user: { id: 1 } }, responseRecorder(), () => { nextCalled = true; });
	assert.equal(nextCalled, true);
});

test('admin guards distinguish admin, superadmin and ordinary users', async () => {
	assert.equal(await checkAdmin({ user: { role: 'admin' } }), true);
	assert.equal(await checkAdmin({ user: { role: 'superadmin' } }), true);
	assert.equal(await checkAdmin({ user: { role: 'user' } }), false);
	assert.equal(await checkAdmin({}), false);

	const userResponse = responseRecorder();
	await requireAdmin({ user: { role: 'user' } }, userResponse, () => assert.fail());
	assert.equal(userResponse.statusCode, 403);

	let nextCalled = false;
	await requireAdmin({ user: { role: 'admin' } }, responseRecorder(), () => { nextCalled = true; });
	assert.equal(nextCalled, true);

	const adminResponse = responseRecorder();
	requireSuperAdmin({ user: { role: 'admin' } }, adminResponse, () => assert.fail());
	assert.equal(adminResponse.statusCode, 403);

	nextCalled = false;
	requireSuperAdmin({ user: { role: 'superadmin' } }, responseRecorder(), () => { nextCalled = true; });
	assert.equal(nextCalled, true);
});

test('login nonce verifies only well-formed current/recent challenges', () => {
	const nonce = currentNonce();
	const slot = verifyNonce(nonce);
	assert.equal(Number.isSafeInteger(slot), true);
	assert.equal(Math.floor(Date.now() / 1000 / SLOT_SECONDS) - slot <= ALLOWED_PAST_SLOTS, true);
	assert.equal(verifyNonce(`${slot + 1}:${nonce.split(':')[1]}`), null);
	assert.equal(verifyNonce(''), null);
	assert.equal(verifyNonce(null), null);
	assert.equal(verifyNonce('abc:deadbeef'), null);
	assert.equal(verifyNonce('1:00'), null);
});

test('nonce rate limiting admits one request per username per interval', () => {
	const username = `test-user-${process.pid}-${Date.now()}`;
	assert.equal(tryAcquireNonceSlot(username), true);
	assert.equal(tryAcquireNonceSlot(username), false);
	assert.equal(tryAcquireNonceSlot(`${username}-other`), true);
});
