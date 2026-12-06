const BASE_URL = '';
const originalFetch = window.fetch.bind(window);
const CURRENT_USER_INFO_URL = new URL('/api/getinfoshort?key=me', window.location.href).href;
const USER_INFO_PATH = '/api/getinfoshort';
const USER_INFO_CACHE_PREFIX = 'cbcfront:user-info:v1:';
const USER_INFO_CACHE_TTL = 5 * 60 * 1000;
const userInfoRequests = new Map();
let userInfoCacheGeneration = 0;

function getCsrfToken() {
	const entry = document.cookie.split('; ').find(row => row.startsWith('__Host-csrf_token='));
	return entry ? decodeURIComponent(entry.slice('__Host-csrf_token='.length)) : '';
}

function clearUserInfoCache() {
	userInfoCacheGeneration++;
	userInfoRequests.clear();
	try {
		for (let index = window.sessionStorage.length - 1; index >= 0; index--) {
			const key = window.sessionStorage.key(index);
			if (key && key.startsWith(USER_INFO_CACHE_PREFIX))
				window.sessionStorage.removeItem(key);
		}
	} catch (error) {
		console.warn('Unable to clear user-info cache:', error);
	}
}

function userInfoCacheKey(url) {
	return USER_INFO_CACHE_PREFIX + encodeURIComponent(url);
}

function cachedUserInfoResponse(url) {
	try {
		const cached = window.sessionStorage.getItem(userInfoCacheKey(url));
		if (!cached) return null;
		const entry = JSON.parse(cached);
		if (!entry || entry.expiresAt <= Date.now() || typeof entry.body !== 'string') {
			window.sessionStorage.removeItem(userInfoCacheKey(url));
			return null;
		}
		return new Response(entry.body, { headers: { 'Content-Type': 'application/json' } });
	} catch (error) {
		console.warn('Unable to read user-info cache:', error);
		return null;
	}
}

async function fetchUserInfo(url, input, init) {
	const cached = cachedUserInfoResponse(url);
	if (cached) return cached;

	let requestPromise = userInfoRequests.get(url);
	if (!requestPromise) {
		const generation = userInfoCacheGeneration;
		requestPromise = originalFetch(input, init).then(async response => {
			if (!response.ok) return response;
			const body = await response.clone().text();
			let result;
			try {
				result = JSON.parse(body);
			} catch (error) {
				console.warn('Unable to parse user-info response for caching:', error);
				return response;
			}
			if (result.status === 'Y' && generation === userInfoCacheGeneration) {
				try {
					window.sessionStorage.setItem(userInfoCacheKey(url), JSON.stringify({
						expiresAt: Date.now() + USER_INFO_CACHE_TTL,
						body
					}));
				} catch (error) {
					console.warn('Unable to write user-info cache:', error);
				}
			}
			return response;
		});
		userInfoRequests.set(url, requestPromise);
	}

	try {
		return (await requestPromise).clone();
	} finally {
		if (userInfoRequests.get(url) === requestPromise)
			userInfoRequests.delete(url);
	}
}

window.fetch = async function(input, init = {}) {
	const request = input instanceof Request ? input : null;
	const method = (init.method || (request && request.method) || 'GET').toUpperCase();
	const url = request ? request.url : input;
	const parsedUrl = new URL(url, window.location.href);
	const isSameOrigin = parsedUrl.origin === window.location.origin;
	const credentials = init.credentials !== undefined
		? init.credentials
		: (request ? request.credentials : 'same-origin');
	const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
	if (isMutation && isSameOrigin && parsedUrl.pathname.startsWith('/api/')) {
		clearUserInfoCache();
	}
	if (isMutation && isSameOrigin) {
		const headers = new Headers(request ? request.headers : undefined);
		new Headers(init.headers).forEach((value, name) => headers.set(name, value));
		const token = getCsrfToken();
		if (token) headers.set('X-CSRF-Token', token);
		init = { ...init, headers };
	}
	if (isMutation && isSameOrigin && parsedUrl.pathname.startsWith('/api/')) {
		try {
			return await originalFetch(input, init);
		} finally {
			clearUserInfoCache();
		}
	}
	if (method === 'GET' && isSameOrigin && ['same-origin', 'include'].includes(credentials) &&
		parsedUrl.pathname === USER_INFO_PATH &&
		parsedUrl.searchParams.has('key'))
		return fetchUserInfo(parsedUrl.href, input, init);
	return originalFetch(input, init);
};

async function getusername(uid) {
	const response = await fetch(`${BASE_URL}/api/getinfoshort?key=${encodeURIComponent(uid)}`);
	const userInfo = await response.json();
	return userInfo.username || null;
}

async function getuid(username) {
	const response = await fetch(`${BASE_URL}/api/getinfoshort?key=${encodeURIComponent(username)}`);
	const userInfo = await response.json();
	return userInfo.uid || null;
}

async function checkLogin() {
	const loginArea = document.getElementById('login-area');
	const statusIndicator = document.getElementById('statusIndicator');
	if (!loginArea || !statusIndicator || !document.getElementById('statusText') ||
		!document.getElementById('login-status')) return false;
	try {
		const response = await fetch(CURRENT_USER_INFO_URL);
		const result = await response.json();
		if (result.status !== 'Y') {
			loginArea.innerHTML = `<button class="login-btn" onclick="window.location.href='/login'">登录</button>`;
			document.getElementById('statusText').textContent = '未登录';
			statusIndicator.className = 'status-indicator logged-out';
			return false;
		}

		const username = result.username || '已登录用户';
		loginArea.innerHTML = `<div class="logged-in">欢迎，${username}</div>`;
		document.getElementById('statusText').textContent = '已登录';
		document.getElementById('login-status').innerHTML = '<div class="status-indicator" id="statusIndicator"><div class="status-indicator logged-in" id="statusIndicator"></div></div><span id="statusText">已登录</span><div class="logout-popup"><button onclick="logout()">登出</button></div>';
		document.getElementById('login-status').className = 'logged-in';
		statusIndicator.className = 'status-indicator logged-in';
		return true;
	} catch (error) {
		loginArea.innerHTML = `<button class="login-btn" onclick="window.location.href='/login'">登录</button>`;
		document.getElementById('statusText').textContent = '检查登录状态失败';
		statusIndicator.className = 'status-indicator logged-out';
		console.error('Error during login check:', error);
		return false;
	}
}

async function logout() {
	try {
		const response = await fetch(`${BASE_URL}/api/logout`, { method: 'POST' });
		const result = await response.json();
		if (result.status !== 'Y') throw new Error(result.error || '退出失败');
		location.reload();
	} catch (error) {
		console.error('Logout failed:', error);
		alert('退出登录失败，请重试');
	}
}

document.addEventListener('DOMContentLoaded', async () => { await checkLogin(); });
