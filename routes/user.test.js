const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const db = require('../db');
const logger = require('../logger');
const { packParams, parsePack } = db;
const router = require('./user');

const originalGetAccount = db.getAccount;
const originalLogSecurity = logger.logSecurity;
const originalLogError = logger.logError;
const testUser = { id: 42, username: 'test-user', role: 'user' };
let fakeBackendError;
const accountConnection = {
	async send(command, payload) {
		if (command === 'L') {
			return { command: 'Y', data: packParams(['middleware-session-id']) };
		}
		if (command === 'U') {
			const params = parsePack(payload).map(part => part.toString('utf8'));
			if (params[0] === 'username') return { command: 'Y', data: packParams(['42']) };
			if (params[0] === 'any') {
				return {
					command: 'Y',
					data: packParams(['42', testUser.username, 'no', '', 'user', '', '', '']),
				};
			}
		}
		throw new Error(`Unexpected fake middleware command: ${command}`);
	},
};

const app = express();
app.use(express.json());
app.use((req, res, next) => {
	if (req.get('x-test-user') === 'authenticated') req.user = testUser;
	next();
});
app.use('/api', router);

let server;
let baseUrl;

test.before(async () => {
	db.getAccount = () => accountConnection;
	logger.logSecurity = async () => {};
	logger.logError = async (_message, error) => { fakeBackendError = error; };
	server = app.listen(0, '127.0.0.1');
	await new Promise((resolve, reject) => {
		server.once('listening', resolve);
		server.once('error', reject);
	});
	baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
	db.getAccount = originalGetAccount;
	logger.logSecurity = originalLogSecurity;
	logger.logError = originalLogError;
	if (server) await new Promise((resolve, reject) => {
		server.close(error => error ? reject(error) : resolve());
	});
});

test('verifycookie trusts request authentication, not a query-string cookie', async () => {
	const anonymous = await fetch(`${baseUrl}/api/verifycookie?cookie=forged-session`);
	assert.deepEqual(await anonymous.json(), { status: 'N' });

	const authenticated = await fetch(`${baseUrl}/api/verifycookie`, {
		headers: { 'x-test-user': 'authenticated' },
	});
	assert.deepEqual(await authenticated.json(), { status: 'Y' });
});

test('current-user profile lookup requires authenticated request context', async () => {
	const denied = await fetch(`${baseUrl}/api/getinfoshort?key=me`);
	assert.equal(denied.status, 401);

	const response = await fetch(`${baseUrl}/api/getinfoshort?key=me`, {
		headers: { 'x-test-user': 'authenticated' },
	});
	const result = await response.json();
	assert.equal(result.status, 'Y', `${JSON.stringify(result)}; ${fakeBackendError}`);
	assert.equal(result.uid, 42);
	assert.equal(result.username, testUser.username);
});

test('successful login sets an HttpOnly Secure Lax cookie and never returns it in JSON', async () => {
	const username = `test-login-${process.pid}-${Date.now()}`;
	const challengeResponse = await fetch(`${baseUrl}/api/login?username=${encodeURIComponent(username)}`);
	const challenge = await challengeResponse.json();
	assert.equal(challenge.status, 'Y');
	assert.equal(typeof challenge.nonce, 'string');

	const response = await fetch(`${baseUrl}/api/login`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			username,
			nonce: challenge.nonce,
			argonval: Buffer.alloc(32).toString('base64'),
		}),
	});
	assert.deepEqual(await response.json(), { status: 'Y' });
	const setCookie = response.headers.get('set-cookie');
	assert.match(setCookie, /user_cookie=middleware-session-id/);
	assert.match(setCookie, /HttpOnly/i);
	assert.match(setCookie, /Secure/i);
	assert.match(setCookie, /SameSite=Lax/i);
	assert.match(setCookie, /Max-Age=86400/i);
});

test('logout expires session and CSRF cookies', async () => {
	const response = await fetch(`${baseUrl}/api/logout`, { method: 'POST' });
	assert.deepEqual(await response.json(), { status: 'Y' });
	const setCookie = response.headers.get('set-cookie');
	assert.match(setCookie, /user_cookie=/);
	assert.match(setCookie, /__Host-csrf_token=/);
	assert.match(setCookie, /Expires=Thu, 01 Jan 1970/i);
});
