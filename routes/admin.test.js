const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const db = require('../db');
const logger = require('../logger');
const router = require('./admin');

const originalGetAccount = db.getAccount;
const originalLogError = logger.logError;
let activeUserLookups = 0;
let maxActiveUserLookups = 0;

const accountConnection = {
	async send(command, payload) {
		if (command === 'S') {
			return { command: 'Y', data: db.packParams(['0', '0', '0', '10', '0']) };
		}
		if (command === 'U') {
			const params = db.parsePack(payload);
			if (params[0].toString('utf8') !== 'uid') throw new Error('Unexpected user query');

			if (params[2].toString('utf8') === 'flag') {
				return { command: 'Y', data: db.packParams([Buffer.from([0x02, 0, 0, 0, 0, 0])]) };
			}

			activeUserLookups++;
			maxActiveUserLookups = Math.max(maxActiveUserLookups, activeUserLookups);
			await new Promise(resolve => setTimeout(resolve, 20));
			activeUserLookups--;
			const id = params[1].toString('utf8');
			return {
				command: 'Y',
				data: db.packParams([
					id,
					`user-${id}`,
					Buffer.from([0x02, 0, 0, 0, 0, 0]),
					'user',
					'',
					''
				])
			};
		}
		throw new Error(`Unexpected fake middleware command: ${command}`);
	}
};

const app = express();
app.use((req, res, next) => {
	if (req.get('x-test-user') === 'admin')
		req.user = { id: 99, username: 'admin', role: 'admin' };
	next();
});
app.use('/api', router);

let server;
let baseUrl;

test.before(async () => {
	db.getAccount = () => accountConnection;
	logger.logError = async () => {};
	server = app.listen(0, '127.0.0.1');
	await new Promise((resolve, reject) => {
		server.once('listening', resolve);
		server.once('error', reject);
	});
	baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
	db.getAccount = originalGetAccount;
	logger.logError = originalLogError;
	if (server) await new Promise((resolve, reject) => {
		server.close(error => error ? reject(error) : resolve());
	});
});

test('admin user list loads page details concurrently', async () => {
	activeUserLookups = 0;
	maxActiveUserLookups = 0;
	const response = await fetch(`${baseUrl}/api/users?page=1`, {
		headers: { 'x-test-user': 'admin' }
	});
	const result = await response.json();

	assert.equal(response.status, 200);
	assert.equal(result.status, 'Y');
	assert.equal(result.users.length, 10);
	assert.ok(maxActiveUserLookups > 1, `expected concurrent user lookups, got ${maxActiveUserLookups}`);
});
