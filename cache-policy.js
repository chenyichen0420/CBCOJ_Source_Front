const COOKIE_SCOPED_GETS = new Set([
	'/verifycookie',
	'/mypermissions',
	'/record',
	'/recordlist',
	'/articles',
]);

function isUserCookiePresent(req) {
	const cookies = req.headers.cookie;
	if (typeof cookies !== 'string') return false;
	return cookies.split(';').some(cookie => {
		const separator = cookie.indexOf('=');
		return separator >= 0 &&
			cookie.slice(0, separator).trim() === 'user_cookie' &&
			cookie.slice(separator + 1).trim().length > 0;
	});
}

function createApiCacheMiddleware({
	cloudflareUserCookieCacheKey = process.env.CBCOJ_CF_USER_COOKIE_CACHE_KEY === 'true'
} = {}) {
	return (req, res, next) => {
		res.set('Cache-Control', 'no-store');
		if (req.method !== 'GET') return next();

		if (/^\/avatar\/[^/]+$/.test(req.path)) {
			res.set('Cache-Control', 'public, max-age=900, s-maxage=900');
			return next();
		}

		if (req.path === '/getinfoshort') {
			if (req.query.key === 'me') {
				res.set('Cache-Control', 'private, no-cache');
				res.vary('Cookie');
				if (cloudflareUserCookieCacheKey && req.user && isUserCookiePresent(req))
					res.set('Cloudflare-CDN-Cache-Control', 'public, s-maxage=300');
				return next();
			}
			if (typeof req.query.key === 'string' && req.query.key.length > 0) {
				res.set('Cache-Control', 'public, max-age=300, s-maxage=300');
				return next();
			}
		}

		if (COOKIE_SCOPED_GETS.has(req.path)) {
			res.set('Cache-Control', 'private, no-cache');
			res.vary('Cookie');
		}
		next();
	};
}

module.exports = { createApiCacheMiddleware };
