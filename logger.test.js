const test = require('node:test');
const assert = require('node:assert/strict');
const { getClientIp } = require('./logger');

test('getClientIp prefers forwarded headers and removes IPv4-mapped IPv6 prefix', () => {
	assert.equal(getClientIp({ headers: { 'x-forwarded-for': '203.0.113.8' } }), '203.0.113.8');
	assert.equal(getClientIp({ headers: { 'x-real-ip': '192.0.2.4' } }), '192.0.2.4');
	assert.equal(getClientIp({
		headers: {},
		connection: { remoteAddress: '::ffff:192.168.1.7' },
	}), '192.168.1.7');
	assert.equal(getClientIp({
		headers: {},
		connection: {},
		socket: { remoteAddress: '::1' },
	}), '::1');
	assert.equal(getClientIp({ headers: {}, connection: {}, socket: {}, ip: '127.0.0.1' }), '127.0.0.1');
	assert.equal(getClientIp({ headers: {}, connection: {}, socket: {} }), 'unknown');
});
