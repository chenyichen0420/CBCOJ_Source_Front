const BASE_URL = '';
const originalFetch = window.fetch.bind(window);

function getCsrfToken() {
	const entry = document.cookie.split('; ').find(row => row.startsWith('__Host-csrf_token='));
	return entry ? decodeURIComponent(entry.slice('__Host-csrf_token='.length)) : '';
}

window.fetch = function(input, init = {}) {
	const request = input instanceof Request ? input : null;
	const method = (init.method || (request && request.method) || 'GET').toUpperCase();
	const url = request ? request.url : input;
	if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) &&
		new URL(url, window.location.href).origin === window.location.origin) {
		const headers = new Headers(request ? request.headers : undefined);
		new Headers(init.headers).forEach((value, name) => headers.set(name, value));
		const token = getCsrfToken();
		if (token) headers.set('X-CSRF-Token', token);
		init = { ...init, headers };
	}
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
		const response = await fetch(`${BASE_URL}/api/verifycookie`);
		const result = await response.json();
		if (result.status !== 'Y') {
			loginArea.innerHTML = `<button class="login-btn" onclick="window.location.href='/login'">登录</button>`;
			document.getElementById('statusText').textContent = '未登录';
			statusIndicator.className = 'status-indicator logged-out';
			return false;
		}

		let username = '已登录用户';
		try {
			const userInfoResponse = await fetch(`${BASE_URL}/api/getinfoshort?key=me`);
			const userInfo = await userInfoResponse.json();
			username = userInfo.username || username;
		} catch (error) {
			console.error('Failed to load current user:', error);
		}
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
