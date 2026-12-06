const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, 'webpage/assets/checklogin.js'), 'utf8');

function createBrowser(fetchImpl) {
	const values = new Map();
	const document = {
		cookie: '__Host-csrf_token=test-csrf',
		addEventListener() {},
		getElementById() { return null; },
	};
	const window = {
		fetch: fetchImpl,
		location: {
			href: 'https://example.test/settings',
			origin: 'https://example.test',
		},
		sessionStorage: {
			getItem(key) { return values.get(key) || null; },
			setItem(key, value) { values.set(key, value); },
			removeItem(key) { values.delete(key); },
			get length() { return values.size; },
			key(index) { return Array.from(values.keys())[index] || null; },
		},
	};
	vm.runInNewContext(source, {
		window,
		document,
		URL,
		Request,
		Headers,
		Response,
		Map,
		Date,
		JSON,
		console,
	});
	return window;
}

test('user-info GETs are shared in flight and cached until an API mutation', async () => {
	let fetchCount = 0;
	let mutationHeaders;
	const window = createBrowser(async (_input, init = {}) => {
		fetchCount++;
		if (init.method === 'POST') {
			mutationHeaders = new Headers(init.headers);
			return new Response('{"status":"Y"}', {
				headers: { 'Content-Type': 'application/json' },
			});
		}
		await new Promise(resolve => setTimeout(resolve, 10));
		return new Response('{"status":"Y","uid":42,"username":"test-user"}', {
			headers: { 'Content-Type': 'application/json' },
		});
	});
	const url = '/api/getinfoshort?key=me';

	const [first, concurrent] = await Promise.all([window.fetch(url), window.fetch(url)]);
	assert.deepEqual(await first.json(), { status: 'Y', uid: 42, username: 'test-user' });
	assert.deepEqual(await concurrent.json(), { status: 'Y', uid: 42, username: 'test-user' });
	assert.equal(fetchCount, 1);

	const cached = await window.fetch(url);
	assert.equal((await cached.json()).username, 'test-user');
	assert.equal(fetchCount, 1);

	await window.fetch(url, { credentials: 'omit' });
	assert.equal(fetchCount, 2);

	const publicUserUrl = '/api/getinfoshort?key=42';
	await window.fetch(publicUserUrl);
	await window.fetch(publicUserUrl);
	assert.equal(fetchCount, 3);

	await window.fetch('/api/updinfoshort', { method: 'POST' });
	assert.equal(mutationHeaders.get('X-CSRF-Token'), 'test-csrf');
	const refreshed = await window.fetch(url);
	assert.equal((await refreshed.json()).username, 'test-user');
	assert.equal(fetchCount, 5);
});
