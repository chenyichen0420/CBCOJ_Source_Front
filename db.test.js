const test = require('node:test');
const assert = require('node:assert/strict');
const { packParams, parsePack, parseJudgeResult, buildPacket, RECORD_PAGE_SIZE } = require('./db');

test('packParams and parsePack round-trip empty, text, binary and length-boundary values', () => {
	const values = [
		Buffer.alloc(0),
		Buffer.from('CBCOJ', 'utf8'),
		Buffer.from([0, 0xff, 0x80, 1]),
		Buffer.alloc(128, 0x41),
		Buffer.alloc(129, 0x42),
		Buffer.alloc(65536, 0x43),
		Buffer.alloc(0),
	];
	const parsed = parsePack(packParams(values));
	assert.equal(parsed.length, values.length);
	values.forEach((value, index) => assert.deepEqual(parsed[index], value));
	assert.deepEqual(parsePack(Buffer.alloc(0)), []);
});

test('parsePack rejects invalid input and truncated length or value data', () => {
	assert.throws(() => parsePack('not a buffer'), /must be a Buffer/);
	assert.throws(() => parsePack(Buffer.from([0, 0])), /incomplete length prefix/);
	assert.throws(() => parsePack(Buffer.from([0x80])), /incomplete value/);
	assert.throws(() => parsePack(Buffer.from([0, 0, 2, 0x41])), /incomplete value/);
});

test('buildPacket writes the command, sequence, three-byte length and payload', () => {
	const payload = Buffer.from([0, 1, 2, 255]);
	const packet = buildPacket('Q', 17, payload);
	assert.deepEqual(packet.subarray(0, 5), Buffer.from([0x51, 17, 0, 0, 4]));
	assert.deepEqual(packet.subarray(5), payload);
	assert.equal(RECORD_PAGE_SIZE, 20);
});

test('parseJudgeResult parses valid results and repairs the legacy detail representation', () => {
	const normal = { detail: [{ total: { code: 200 } }] };
	assert.deepEqual(parseJudgeResult(JSON.stringify(normal)), normal);
	assert.deepEqual(
		parseJudgeResult('{"status":"Y","detail":["total":{"code":200}}]}'),
		{ status: 'Y', detail: [{ total: { code: 200 } }] },
	);
});

test('parseJudgeResult reports malformed JSON it cannot repair', () => {
	assert.throws(() => parseJudgeResult('not json'), /Invalid record result JSON/);
	assert.throws(() => parseJudgeResult('{"detail":['), /Invalid record result JSON/);
});
