const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = __dirname;
const viewsDir = path.join(root, 'views');
const assetsDir = path.join(root, 'webpage/assets');

test('math-enabled templates load the KaTeX stylesheet', () => {
	const mathTemplates = fs.readdirSync(viewsDir)
		.filter(file => file.endsWith('.ejs'))
		.filter(file => {
			const source = fs.readFileSync(path.join(viewsDir, file), 'utf8');
			return /katex\.min\.js|renderMathInElement/.test(source);
		});

	assert.ok(mathTemplates.length > 0);
	for (const file of mathTemplates) {
		const source = fs.readFileSync(path.join(viewsDir, file), 'utf8');
		assert.match(source, /href=["']\/assets\/katex\.min\.css["']/, `${file} must load KaTeX CSS`);
	}
});

test('shared styles do not hide KaTeX visual output', () => {
	const sharedCss = fs.readFileSync(path.join(assetsDir, 'layout.css'), 'utf8');
	const contestTemplate = fs.readFileSync(path.join(viewsDir, 'contest.ejs'), 'utf8');
	const cssSources = `${sharedCss}\n${contestTemplate}`;
	const hiddenVisualMath = /\.katex-html\s*\[\s*aria-hidden\s*=\s*["']true["']\s*\]\s*\{[^}]*display\s*:\s*none/i;

	assert.doesNotMatch(cssSources, hiddenVisualMath);
});
