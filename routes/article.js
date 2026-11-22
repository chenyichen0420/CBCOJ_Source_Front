const express = require('express');
const router = express.Router();
const pool = require('../db');
const logger = require('../logger');
const { requireLogin, requirePermission } = require('../auth');
const { validateInt, validateString } = require('../validation');

const ARTICLE_TYPES = new Set(['solution', 'other']);
const MAX_ARTICLE_CONTENT_BYTES = 100_000;
const ARTICLE_SUMMARY_FIELDS = 8;

function validArticleId(value) {
	return validateInt(value, { positive: true, min: 1, max: 0xFFFFFF });
}

function validateArticleInput(body) {
	const titleErr = validateString(body.title, { minLen: 1, maxLen: 200 });
	if (titleErr) return `title: ${titleErr}`;
	if (/[\r\n]/.test(body.title)) return 'title 不能包含换行符';
	if (Buffer.byteLength(body.title, 'utf8') > 200) return 'title 不能超过 200 字节';
	if (!ARTICLE_TYPES.has(body.type)) return 'type 必须为 solution 或 other';
	if (typeof body.is_public !== 'boolean') return 'is_public 必须为布尔值';
	const contentErr = validateString(body.content, { minLen: 0 });
	if (contentErr) return `content: ${contentErr}`;
	if (Buffer.byteLength(body.content, 'utf8') > MAX_ARTICLE_CONTENT_BYTES)
		return 'content 不能超过 100000 字节';
	if (body.type === 'solution') {
		const problemErr = validateInt(body.problem_id, { positive: true, min: 1, max: 131071 });
		if (problemErr) return `problem_id: ${problemErr}`;
	} else if (body.problem_id !== null && body.problem_id !== undefined &&
		body.problem_id !== '' && body.problem_id !== 0 && body.problem_id !== '0') {
		return 'other 类型文章不能关联题目';
	}
	return null;
}

async function sendArticleRequest(req, command, params = []) {
	const response = await pool.getJudge().send(command, pool.packParams([
		req.userCookie, ...params.map(value => String(value))
	]));
	const parts = pool.parsePack(response.data).map(part => part.toString('utf8'));
	if (response.command === 'Y') return { parts };
	const error = parts[0] || '文章服务请求失败';
	const status = /access denied|permission denied|no access/i.test(error) ? 403 :
		/article not found/i.test(error) ? 404 : 400;
	return { error, status };
}

function asIsoDate(seconds) {
	const date = new Date(Number(seconds) * 1000);
	return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function decodeStoredText(value) {
	const decoded = Buffer.from(value, 'base64').toString('utf8');
	return Buffer.from(decoded, 'utf8').toString('base64') === value
		? (decoded === '\0' ? '' : decoded)
		: value;
}

async function getProblemTitle(problemId) {
	const response = await pool.getJudge().send('P', pool.packParams([
		String(problemId), 'title'
	]));
	if (response.command !== 'Y') {
		const parts = pool.parsePack(response.data);
		throw new Error(parts[0]?.toString('utf8') || `Problem ${problemId} unavailable`);
	}
	const parts = pool.parsePack(response.data);
	if (parts.length !== 1) throw new Error('题目标题响应格式无效');
	return decodeStoredText(parts[0].toString('utf8'));
}

function parseSummary(parts) {
	if (parts.length !== ARTICLE_SUMMARY_FIELDS) throw new Error('文章索引响应格式无效');
	return {
		id: Number(parts[0]),
		title: parts[1],
		type: parts[2],
		is_public: parts[3] === '1',
		problem_id: Number(parts[4]),
		author: { id: Number(parts[5]), username: parts[6] },
		updated_at: asIsoDate(parts[7])
	};
}

async function listArticles(req, res, scope, page, pageSize, pid) {
	try {
		const result = await sendArticleRequest(req, 'i', [
			scope === 'archive' ? 'archive' : pid,
			(page - 1) * pageSize,
			pageSize
		]);
		if (result.error) return res.status(result.status).json({ status: 'N', error: result.error });
		const [totalText, countText, ...data] = result.parts;
		const total = Number(totalText);
		const count = Number(countText);
		if (!Number.isInteger(total) || total < 0 || !Number.isInteger(count) ||
			count < 0 || data.length !== count * ARTICLE_SUMMARY_FIELDS)
			throw new Error('文章索引响应格式无效');
		const articles = Array.from({ length: count }, (_, index) =>
			parseSummary(data.slice(index * ARTICLE_SUMMARY_FIELDS, (index + 1) * ARTICLE_SUMMARY_FIELDS)));
		return res.json({
			status: 'Y', articles, page, total,
			total_pages: Math.max(1, Math.ceil(total / pageSize))
		});
	} catch (err) {
		logger.logError(`Article list failed: ${err.message}`, err);
		return res.status(502).json({ status: 'N', error: '文章列表暂时不可用' });
	}
}

router.get('/articles', requireLogin, async (req, res) => {
	const page = req.query.page === undefined ? 1 : Number(req.query.page);
	const pageSize = req.query.page_size === undefined ? 20 : Number(req.query.page_size);
	if (validateInt(page, { positive: true, min: 1, max: 2147483647 }))
		return res.status(400).json({ status: 'N', error: 'page 必须是正整数' });
	if (validateInt(pageSize, { positive: true, min: 1, max: 50 }))
		return res.status(400).json({ status: 'N', error: 'page_size 必须为 1-50' });
	const scope = req.query.scope === undefined ? 'recent' : req.query.scope;
	if (scope !== 'recent' && scope !== 'archive')
		return res.status(400).json({ status: 'N', error: 'scope 必须为 recent 或 archive' });
	let pid = 0;
	if (scope === 'recent' && req.query.pid !== undefined) {
		const pidErr = validateInt(req.query.pid, { positive: false, min: 0, max: 131071 });
		if (pidErr) return res.status(400).json({ status: 'N', error: `pid: ${pidErr}` });
		pid = Number(req.query.pid);
	}
	return listArticles(req, res, scope, page, pageSize, pid);
});

router.get('/articles/:id', requireLogin, async (req, res) => {
	const idErr = validArticleId(req.params.id);
	if (idErr) return res.status(400).json({ status: 'N', error: `id: ${idErr}` });
	try {
		const result = await sendArticleRequest(req, 'g', [req.params.id]);
		if (result.error) return res.status(result.status).json({ status: 'N', error: result.error });
		if (result.parts.length !== 9) throw new Error('文章响应格式无效');
		const [id, title, type, isPublic, problemId, authorId, username, updatedAt, content] = result.parts;
		const associatedProblemId = Number(problemId);
		const problemTitle = type === 'solution' && associatedProblemId > 0
			? await getProblemTitle(associatedProblemId)
			: null;
		return res.json({
			status: 'Y',
			article: {
				id: Number(id), title, type, is_public: isPublic === '1',
				problem_id: associatedProblemId, problem_title: problemTitle,
				author: { id: Number(authorId), username },
				updated_at: asIsoDate(updatedAt), content
			}
		});
	} catch (err) {
		logger.logError(`Article read failed for ${req.params.id}: ${err.message}`, err);
		return res.status(502).json({ status: 'N', error: '文章暂时不可用' });
	}
});

router.post('/articles', requirePermission('can_manage_articles'), async (req, res) => {
	const body = req.body || {};
	const inputErr = validateArticleInput(body);
	if (inputErr) return res.status(400).json({ status: 'N', error: inputErr });
	try {
		const result = await sendArticleRequest(req, 'a', [
			body.title, body.type, body.is_public ? 1 : 0,
			body.type === 'solution' ? body.problem_id : 0, body.content
		]);
		if (result.error) return res.status(result.status).json({ status: 'N', error: result.error });
		if (result.parts.length !== 1 || validArticleId(result.parts[0]))
			throw new Error('文章创建响应格式无效');
		return res.json({ status: 'Y', id: Number(result.parts[0]) });
	} catch (err) {
		logger.logError(`Article creation failed for user ${req.user.id}: ${err.message}`, err);
		return res.status(502).json({ status: 'N', error: '文章创建失败' });
	}
});

router.put('/articles/:id', requirePermission('can_manage_articles'), async (req, res) => {
	const idErr = validArticleId(req.params.id);
	if (idErr) return res.status(400).json({ status: 'N', error: `id: ${idErr}` });
	const body = req.body || {};
	const inputErr = validateArticleInput(body);
	if (inputErr) return res.status(400).json({ status: 'N', error: inputErr });
	try {
		const result = await sendArticleRequest(req, 'e', [
			req.params.id, body.title, body.type, body.is_public ? 1 : 0,
			body.type === 'solution' ? body.problem_id : 0, body.content
		]);
		if (result.error) return res.status(result.status).json({ status: 'N', error: result.error });
		return res.json({ status: 'Y', id: Number(req.params.id) });
	} catch (err) {
		logger.logError(`Article update failed for ${req.params.id}: ${err.message}`, err);
		return res.status(502).json({ status: 'N', error: '文章保存失败' });
	}
});

router.post('/articles/:id/archive', requirePermission('can_manage_articles'), async (req, res) => {
	const idErr = validArticleId(req.params.id);
	if (idErr) return res.status(400).json({ status: 'N', error: `id: ${idErr}` });
	try {
		const result = await sendArticleRequest(req, 'r', [req.params.id]);
		if (result.error) return res.status(result.status).json({ status: 'N', error: result.error });
		return res.json({ status: 'Y', id: Number(req.params.id) });
	} catch (err) {
		logger.logError(`Article archive failed for ${req.params.id}: ${err.message}`, err);
		return res.status(502).json({ status: 'N', error: '文章归档失败' });
	}
});

router.delete('/articles/:id', requirePermission('can_manage_articles'), async (req, res) => {
	const idErr = validArticleId(req.params.id);
	if (idErr) return res.status(400).json({ status: 'N', error: `id: ${idErr}` });
	try {
		const result = await sendArticleRequest(req, 'd', [req.params.id]);
		if (result.error) return res.status(result.status).json({ status: 'N', error: result.error });
		return res.json({ status: 'Y', id: Number(req.params.id) });
	} catch (err) {
		logger.logError(`Article deletion failed for ${req.params.id}: ${err.message}`, err);
		return res.status(502).json({ status: 'N', error: '文章删除失败' });
	}
});

router.get('/problems/:id/solutions', requireLogin, async (req, res) => {
	const idErr = validateInt(req.params.id, { positive: true, min: 1, max: 131071 });
	if (idErr) return res.status(400).json({ status: 'N', error: `id: ${idErr}` });
	try {
		const result = await sendArticleRequest(req, 'i', [req.params.id, 0, 50]);
		if (result.error) return res.status(result.status).json({ status: 'N', error: result.error });
		const [totalText, countText, ...data] = result.parts;
		const count = Number(countText);
		if (!Number.isInteger(Number(totalText)) || Number(totalText) < 0 ||
			!Number.isInteger(count) || count < 0 ||
			data.length !== count * ARTICLE_SUMMARY_FIELDS)
			throw new Error('题解索引响应格式无效');
		const solutions = Array.from({ length: count }, (_, index) =>
			parseSummary(data.slice(index * ARTICLE_SUMMARY_FIELDS, (index + 1) * ARTICLE_SUMMARY_FIELDS)));
		return res.json({ status: 'Y', solutions });
	} catch (err) {
		logger.logError(`Problem solution list failed for ${req.params.id}: ${err.message}`, err);
		return res.status(502).json({ status: 'N', error: '题解列表暂时不可用' });
	}
});

module.exports = router;
