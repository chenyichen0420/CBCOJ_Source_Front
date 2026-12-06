const test = require('node:test');
const assert = require('node:assert/strict');
const {
	createCsrfToken,
	getTrustedOrigin,
	hasTrustedRequestSource,
	isLocalAddress,
	isValidCsrfToken,
	shouldIssueCsrfCookie,
	tokensMatch,
} = require('./security');

const allowedOrigins = ['https://oj.lzj-blog.top', 'https://cbcoj.dpdns.org'];

function requestHeaders(headers) {
	return { get: name => headers[name.toLowerCase()] };
}

test('accepts only configured origins and local network addresses', () => {
	assert.equal(getTrustedOrigin('https://oj.lzj-blog.top', allowedOrigins, true), 'https://oj.lzj-blog.top');
	assert.equal(getTrustedOrigin('http://192.168.1.20:8630', allowedOrigins, true), 'http://192.168.1.20:8630');
	assert.equal(getTrustedOrigin('https://attacker.example', allowedOrigins, true), null);
	assert.equal(getTrustedOrigin('https://oj.lzj-blog.top/path', allowedOrigins, true), null);
	assert.equal(isLocalAddress('127.0.0.1'), true);
	assert.equal(isLocalAddress('::1'), true);
	assert.equal(isLocalAddress('8.8.8.8'), false);
});

test('requires a valid and consistent source for state-changing requests', () => {
	assert.equal(hasTrustedRequestSource(requestHeaders({
		origin: 'https://oj.lzj-blog.top',
		referer: 'https://oj.lzj-blog.top/account',
	}), allowedOrigins, true), true);
	assert.equal(hasTrustedRequestSource(requestHeaders({
		origin: 'https://oj.lzj-blog.top',
		referer: 'https://attacker.example/',
	}), allowedOrigins, true), false);
	assert.equal(hasTrustedRequestSource(requestHeaders({}), allowedOrigins, true), false);
	assert.equal(hasTrustedRequestSource(requestHeaders({}), allowedOrigins), true);
});

test('CSRF token is signed and compared without accepting tampering', () => {
	const token = createCsrfToken();
	assert.equal(isValidCsrfToken(token), true);
	assert.equal(tokensMatch(token, token), true);
	assert.equal(tokensMatch(token, `${token}x`), false);
	assert.equal(isValidCsrfToken(`${token}x`), false);
});

test('CSRF cookie is issued only for HTML page navigations', () => {
	const request = (method, path, accept) => ({
		method,
		path,
		get: name => name === 'accept' ? accept : undefined
	});
	assert.equal(shouldIssueCsrfCookie(request('GET', '/settings', 'text/html')), true);
	assert.equal(shouldIssueCsrfCookie(request('GET', '/api/getinfoshort', '*/*')), false);
	assert.equal(shouldIssueCsrfCookie(request('POST', '/api/logout', 'text/html')), false);
	assert.equal(shouldIssueCsrfCookie(request('GET', '/settings', 'application/json')), false);
});
