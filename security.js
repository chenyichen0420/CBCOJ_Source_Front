const crypto = require('crypto');
const net = require('net');

const csrfSecret = crypto.randomBytes(32);

function isLocalAddress(hostname) {
	const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
	if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;

	if (net.isIP(host) === 4) {
		const octets = host.split('.').map(Number);
		return octets[0] === 10 ||
			octets[0] === 127 ||
			(octets[0] === 169 && octets[1] === 254) ||
			(octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
			(octets[0] === 192 && octets[1] === 168);
	}

	if (net.isIP(host) === 6) {
		return host === '::1' ||
			/^f[cd]/i.test(host) ||
			/^fe[89ab]/i.test(host);
	}
	return false;
}

function getTrustedOrigin(value, allowedOrigins, isOriginHeader) {
	if (typeof value !== 'string' || value.length === 0 || value === 'null') return null;
	try {
		const url = new URL(value);
		if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
		if (isOriginHeader && url.origin !== value) return null;
		if (allowedOrigins.includes(url.origin) || isLocalAddress(url.hostname)) return url.origin;
	} catch (_) {
		return null;
	}
	return null;
}

function hasTrustedRequestSource(req, allowedOrigins, requireSource = false) {
	const origin = req.get('origin');
	const referer = req.get('referer');
	const originValue = origin ? getTrustedOrigin(origin, allowedOrigins, true) : null;
	const refererValue = referer ? getTrustedOrigin(referer, allowedOrigins, false) : null;

	if ((origin && !originValue) || (referer && !refererValue)) return false;
	if (originValue && refererValue && originValue !== refererValue) return false;
	return !requireSource || Boolean(originValue || refererValue);
}

function shouldIssueCsrfCookie(req) {
	const accept = req.get('accept') || '';
	return req.method === 'GET' &&
		!req.path.startsWith('/api/') &&
		/(?:^|,)\s*text\/html(?:\s*;|,|$)/i.test(accept);
}

function createCsrfToken() {
	const nonce = crypto.randomBytes(32).toString('base64url');
	const signature = crypto.createHmac('sha256', csrfSecret).update(nonce).digest('hex');
	return `${nonce}.${signature}`;
}

function isValidCsrfToken(token) {
	if (typeof token !== 'string') return false;
	const [nonce, signature, ...rest] = token.split('.');
	if (!nonce || !/^[A-Za-z0-9_-]{43}$/.test(nonce) ||
		!signature || !/^[a-f0-9]{64}$/.test(signature) || rest.length !== 0) return false;
	const expected = crypto.createHmac('sha256', csrfSecret).update(nonce).digest();
	const provided = Buffer.from(signature, 'hex');
	return expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
}

function tokensMatch(expected, received) {
	if (typeof expected !== 'string' || typeof received !== 'string') return false;
	const expectedBuffer = Buffer.from(expected);
	const receivedBuffer = Buffer.from(received);
	return expectedBuffer.length === receivedBuffer.length &&
		crypto.timingSafeEqual(expectedBuffer, receivedBuffer);
}

module.exports = {
	createCsrfToken,
	getTrustedOrigin,
	hasTrustedRequestSource,
	isLocalAddress,
	isValidCsrfToken,
	shouldIssueCsrfCookie,
	tokensMatch,
};
