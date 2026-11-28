const test = require('node:test');
const assert = require('node:assert/strict');
const {
	validateInt,
	validateString,
	validateEmail,
	validateArray,
	validateBoolean,
	validateEnum,
	requireFields,
	requireInt,
	requireString,
	contentLengthGuard,
} = require('./validation');

function runMiddleware(middleware, req) {
	const result = { status: 200, body: null, nextCalled: false };
	const res = {
		status(status) {
			result.status = status;
			return this;
		},
		json(body) {
			result.body = body;
			return this;
		},
	};
	middleware(req, res, () => { result.nextCalled = true; });
	return result;
}

test('validateInt accepts integer numbers and canonical integer strings', () => {
	assert.equal(validateInt(1), null);
	assert.equal(validateInt('42'), null);
	assert.equal(validateInt('-2', { positive: false, min: -2 }), null);
	assert.equal(validateInt(10, { max: 10 }), null);
});

test('validateInt rejects empty, non-integer, unsafe and out-of-range values', () => {
	for (const value of [undefined, null, '', '01', '+1', '1.0', '1e2', NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1, [], {}]) {
		assert.notEqual(validateInt(value), null, `expected ${String(value)} to be rejected`);
	}
	assert.match(validateInt(0), /不能小于/);
	assert.match(validateInt(11, { max: 10 }), /不能大于/);
});

test('validateString enforces type, length and pattern constraints', () => {
	assert.equal(validateString('abc', { minLen: 2, maxLen: 3, pattern: /^[a-z]+$/ }), null);
	assert.match(validateString(undefined), /不能为空/);
	assert.match(validateString(123), /必须为字符串/);
	assert.match(validateString('', { minLen: 1 }), /长度不能小于/);
	assert.match(validateString('abcd', { maxLen: 3 }), /长度不能超过/);
	assert.match(validateString('a1', { pattern: /^[a-z]+$/ }), /格式不正确/);
});

test('validateEmail handles format and maximum length boundaries', () => {
	assert.equal(validateEmail('user@example.test'), null);
	assert.match(validateEmail(undefined), /不能为空/);
	assert.match(validateEmail(12), /必须为字符串/);
	assert.match(validateEmail('not-an-email'), /格式不正确/);
	assert.match(validateEmail(`${'a'.repeat(197)}@a.b`), /长度不能超过/);
});

test('validateArray, validateBoolean and validateEnum check their respective types', () => {
	assert.equal(validateArray([1, 2], { minLen: 2, maxLen: 2 }), null);
	assert.match(validateArray(null), /不能为空/);
	assert.match(validateArray('items'), /必须为数组/);
	assert.match(validateArray([], { minLen: 1 }), /长度不能小于/);
	assert.match(validateArray([1, 2], { maxLen: 1 }), /长度不能超过/);

	for (const value of [true, false, 'true', 'false', 0, 1]) assert.equal(validateBoolean(value), null);
	assert.match(validateBoolean(undefined), /不能为空/);
	assert.match(validateBoolean('yes'), /必须为布尔值/);

	assert.equal(validateEnum('a', ['a', 'b']), null);
	assert.match(validateEnum('', ['a']), /不能为空/);
	assert.match(validateEnum('c', ['a', 'b']), /必须是以下之一/);
});

test('requireFields reports the first missing required value', () => {
	assert.equal(requireFields({ name: 'Ada', enabled: false }, ['name', 'enabled']), null);
	assert.match(requireFields(null, ['name']), /请求体不能为空/);
	assert.match(requireFields({ name: 'Ada', enabled: null }, ['name', 'enabled']), /enabled/);
	assert.match(requireFields({ name: '' }, ['name']), /name/);
});

test('requireInt validates and converts accepted request values', () => {
	const req = { query: { page: '12' } };
	const success = runMiddleware(requireInt('query', 'page', { max: 20 }), req);
	assert.equal(success.nextCalled, true);
	assert.equal(req.query.page, 12);

	const failure = runMiddleware(requireInt('params', 'id'), { params: { id: '0' } });
	assert.equal(failure.status, 400);
	assert.equal(failure.body.status, 'N');
	assert.match(failure.body.error, /^id:/);
});

test('requireString rejects invalid fields and passes valid fields unchanged', () => {
	const successReq = { body: { name: 'Ada' } };
	assert.equal(runMiddleware(requireString('body', 'name', { maxLen: 3 }), successReq).nextCalled, true);
	assert.equal(successReq.body.name, 'Ada');

	const failure = runMiddleware(requireString('body', 'name', { pattern: /^[a-z]+$/ }), { body: { name: 'A1' } });
	assert.equal(failure.status, 400);
	assert.match(failure.body.error, /^name:/);
});

test('contentLengthGuard permits safe methods and bounded decimal bodies', () => {
	for (const method of ['GET', 'HEAD', 'OPTIONS']) {
		assert.equal(runMiddleware(contentLengthGuard(10), {
			method,
			headers: { 'transfer-encoding': 'chunked' },
		}).nextCalled, true);
	}
	assert.equal(runMiddleware(contentLengthGuard(10), {
		method: 'POST',
		headers: { 'content-length': '10' },
	}).nextCalled, true);
});

test('contentLengthGuard rejects ambiguous, missing, malformed and oversized lengths', () => {
	const guard = contentLengthGuard(10);
	const cases = [
		[{ 'content-length': '1', 'transfer-encoding': 'chunked' }, 400],
		[{ 'transfer-encoding': 'chunked' }, 411],
		[{}, 411],
		[{ 'content-length': '1, 1' }, 400],
		[{ 'content-length': '0x10' }, 400],
		[{ 'content-length': '-1' }, 400],
		[{ 'content-length': String(Number.MAX_SAFE_INTEGER + 1) }, 400],
		[{ 'content-length': '11' }, 413],
	];
	for (const [headers, expectedStatus] of cases) {
		const result = runMiddleware(guard, { method: 'POST', headers });
		assert.equal(result.status, expectedStatus, JSON.stringify(headers));
		assert.equal(result.nextCalled, false);
		assert.equal(result.body.status, 'N');
	}
	assert.throws(() => contentLengthGuard(0), /positive safe integer/);
});
