function escapeHtml(value) {
    return String(value || '').replace(/[&<>]/g, character => {
        if (character === '&') return '&amp;';
        if (character === '<') return '&lt;';
        return '&gt;';
    });
}

function normalizeCodeLanguage(language) {
    const aliases = {
        'c++': 'cpp',
        cxx: 'cpp',
        js: 'javascript',
        py: 'python',
        sh: 'bash',
        shell: 'bash',
        ts: 'typescript'
    };
    const normalized = String(language || '').trim().toLowerCase();
    return aliases[normalized] || normalized;
}

async function copyCode(text) {
    if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return;
    }

    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    let copied = false;
    try {
        textarea.select();
        copied = document.execCommand('copy');
    } finally {
        textarea.remove();
    }
    if (!copied) throw new Error('浏览器未能复制代码');
}

function enhanceCodeBlocks(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return;

    root.querySelectorAll('pre').forEach(pre => {
        if (pre.closest('.code-block')) return;

        let code = pre.querySelector('code');
        if (!code) {
            code = document.createElement('code');
            code.textContent = pre.textContent;
            pre.replaceChildren(code);
        }

        const languageClass = Array.from(code.classList)
            .find(className => className.startsWith('language-'));
        const declaredLanguage = pre.dataset.language ||
            code.dataset.language ||
            (languageClass ? languageClass.slice('language-'.length) : '');
        const language = normalizeCodeLanguage(declaredLanguage);
        const label = declaredLanguage ? declaredLanguage.toUpperCase() : 'TEXT';

        const plainText = ['text', 'plaintext', 'plain', 'txt'].includes(language);
        if (window.hljs && !plainText) {
            try {
                if (language && window.hljs.getLanguage(language)) {
                    code.classList.remove(...Array.from(code.classList)
                        .filter(className => className.startsWith('language-')));
                    code.classList.add(`language-${language}`);
                    window.hljs.highlightElement(code);
                } else {
                    const highlighted = window.hljs.highlightAuto(code.textContent);
                    code.innerHTML = highlighted.value;
                    code.classList.add('hljs');
                }
            } catch (error) {
                console.warn('Code highlighting failed', error);
            }
        } else if (!plainText) {
            console.error('Highlight.js is not loaded; code will be shown without syntax highlighting.');
        }

        const wrapper = document.createElement('div');
        wrapper.className = 'code-block';
        const header = document.createElement('div');
        header.className = 'code-block-header';
        const languageLabel = document.createElement('span');
        languageLabel.className = 'code-block-language';
        languageLabel.textContent = label;
        const copyButton = document.createElement('button');
        copyButton.type = 'button';
        copyButton.className = 'code-block-copy';
        copyButton.textContent = '复制';
        copyButton.setAttribute('aria-label', `复制${label}代码`);
        copyButton.setAttribute('aria-live', 'polite');

        header.append(languageLabel, copyButton);
        pre.parentNode.insertBefore(wrapper, pre);
        wrapper.append(header, pre);
    });

    root.querySelectorAll('code').forEach(code => {
        if (!code.closest('pre')) code.classList.add('markdown-inline-code');
    });
}

window.enhanceCodeBlocks = enhanceCodeBlocks;

document.addEventListener('click', async event => {
    const button = event.target instanceof Element
        ? event.target.closest('.code-block-copy')
        : null;
    if (!button) return;

    const code = button.closest('.code-block')?.querySelector('pre code');
    if (!code) return;

    try {
        await copyCode(code.textContent);
        button.textContent = '已复制';
        button.classList.add('copied');
    } catch (error) {
        console.error('Copying code failed', error);
        button.textContent = '复制失败';
        button.classList.add('copy-failed');
    }
    window.setTimeout(() => {
        button.textContent = '复制';
        button.classList.remove('copied', 'copy-failed');
    }, 1800);
});

window.renderMarkdownWithMath = function(markdown) {
    const source = String(markdown || '');
    let html;

    if (typeof marked === 'undefined') {
        html = `<pre><code>${escapeHtml(source)}</code></pre>`;
    } else {
        marked.setOptions({
            breaks: true,
            gfm: true,
            headerIds: false,
            mangle: false
        });

        const formulas = [];
        const placeholderPrefix = 'CBCMATHPLACEHOLDER';
        let prefix = placeholderPrefix;
        while (source.includes(prefix)) prefix += 'X';

        let protectedMarkdown = source.replace(
            /\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)/g,
            formula => {
                const placeholder = `${prefix}${formulas.length}TOKEN`;
                formulas.push(formula);
                return placeholder;
            }
        );
        protectedMarkdown = protectedMarkdown.replace(/\$([^\n$]*?)\$/g, formula => {
            const placeholder = `${prefix}${formulas.length}TOKEN`;
            formulas.push(formula);
            return placeholder;
        });

        html = marked.parse(protectedMarkdown);
        if (typeof DOMPurify !== 'undefined') html = DOMPurify.sanitize(html);

        formulas.forEach((formula, index) => {
            const placeholder = `${prefix}${index}TOKEN`;
            html = html.replaceAll(placeholder, () => escapeMathFormula(formula));
        });
    }

    const template = document.createElement('template');
    template.innerHTML = html;
    enhanceCodeBlocks(template.content);
    return template.innerHTML;
};

document.addEventListener('DOMContentLoaded', () => {
    try {
        const mdNodes = document.querySelectorAll(
            'script[type="text/plain"].raw-markdown, textarea.raw-markdown'
        );
        mdNodes.forEach(node => {
            const container = document.createElement('div');
            const markdown = node instanceof HTMLTextAreaElement ? node.value : node.textContent;
            container.innerHTML = window.renderMarkdownWithMath(markdown || '');
            node.parentNode.replaceChild(container, node);

            if (typeof renderMathInElement !== 'undefined') {
                renderMathInElement(container, {
                    delimiters: [
                        {left: '$$', right: '$$', display: true},
                        {left: '$', right: '$', display: false},
                        {left: '\\(', right: '\\)', display: false},
                        {left: '\\[', right: '\\]', display: true}
                    ],
                    throwOnError: false
                });
            }
        });
        enhanceCodeBlocks(document);
    } catch (error) {
        console.error('markdown-renderer error', error);
    }
});

function escapeMathFormula(formula) {
    return formula.replace(/[<>]/g, character => character === '<' ? '&lt;' : '&gt;');
}
