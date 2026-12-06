const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createApiCacheMiddleware } = require('./cache-policy');

async function requestApi(app, path, init = {}) {
	const server = app.listen(0, '127.0.0.1');
	try {
		await new Promise((resolve, reject) => {
			server.once('listening', resolve);
			server.once('error', reject);
		});
		return await fetch(`http://127.0.0.1:${server.address().port}${path}`, init);
	} finally {
		await new Promise((resolve, reject) => {
			server.close(error => error ? reject(error) : resolve());
		});
	}
}

function createApp(options) {
	const app = express();
	app.use('/api', (req, res, next) => {
		if (req.get('x-test-user') === 'authenticated') req.user = { id: 1 };
		next();
	});
	app.use('/api', createApiCacheMiddleware(options));
	app.get('/api/getinfoshort', (req, res) => res.json({ status: 'Y' }));
	app.get('/api/avatar/:username', (req, res) => res.type('svg').send('<svg/>'));
	app.get('/api/record', (req, res) => res.json({ status: 'Y' }));
	app.post('/api/getinfoshort', (req, res) => res.json({ status: 'Y' }));
	app.get('/api/unknown', (req, res) => res.json({ status: 'Y' }));
	return app;
}

test('personal API reads vary by cookie without becoming shared-cacheable by default', async () => {
	const response = await requestApi(createApp(), '/api/getinfoshort?key=me', {
		headers: {
			'x-test-user': 'authenticated',
			cookie: 'user_cookie=session-id'
		}
	});
	assert.equal(response.headers.get('cache-control'), 'private, no-cache');
	assert.equal(response.headers.get('vary'), 'Cookie');
	assert.equal(response.headers.get('cloudflare-cdn-cache-control'), null);
	assert.equal(response.headers.get('set-cookie'), null);
});

test('public user lookup and avatar endpoints have explicit cache lifetimes', async () => {
	const app = createApp();
	const userResponse = await requestApi(app, '/api/getinfoshort?key=someone');
	assert.equal(userResponse.headers.get('cache-control'), 'public, max-age=300, s-maxage=300');
	assert.equal(userResponse.headers.get('set-cookie'), null);

	const avatarResponse = await requestApi(app, '/api/avatar/someone');
	assert.equal(avatarResponse.headers.get('cache-control'), 'public, max-age=900, s-maxage=900');
	assert.equal(avatarResponse.headers.get('set-cookie'), null);
});

test('private, unknown and state-changing APIs are not shared-cacheable', async () => {
	const app = createApp();
	const privateResponse = await requestApi(app, '/api/record', {
		headers: {
			'x-test-user': 'authenticated',
			cookie: 'user_cookie=session-id'
		}
	});
	assert.equal(privateResponse.headers.get('cache-control'), 'private, no-cache');
	assert.equal(privateResponse.headers.get('vary'), 'Cookie');

	const unknownResponse = await requestApi(app, '/api/unknown');
	assert.equal(unknownResponse.headers.get('cache-control'), 'no-store');

	const mutationResponse = await requestApi(app, '/api/getinfoshort', { method: 'POST' });
	assert.equal(mutationResponse.headers.get('cache-control'), 'no-store');
});

test('Cloudflare edge caching for personal data requires explicit cookie-key opt-in', async () => {
	const response = await requestApi(createApp({ cloudflareUserCookieCacheKey: true }), '/api/getinfoshort?key=me', {
		headers: {
			'x-test-user': 'authenticated',
			cookie: 'user_cookie=session-id'
		}
	});
	assert.equal(response.headers.get('cache-control'), 'private, no-cache');
	assert.equal(response.headers.get('cloudflare-cdn-cache-control'), 'public, s-maxage=300');

	const anonymous = await requestApi(createApp({ cloudflareUserCookieCacheKey: true }), '/api/getinfoshort?key=me');
	assert.equal(anonymous.headers.get('cloudflare-cdn-cache-control'), null);
});
