const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { randomUUID } = require('crypto');
const { getIps } = require('../utils');

const pageTemplate = fs.readFileSync(path.join(__dirname, 'text.html'), 'utf8');

const maxTextsLength = 200;
const textMaxBytes = 10 * 1024 * 1024;
const StorageType = {
    MEMORY: 'memory',
    FILE: 'file',
};

function escapeHtml(value) {
    return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function linkify(text) {
    const urlReg = /(https?:\/\/[^\s<>"']+)/g;

    return escapeHtml(text).replace(urlReg, url => {
        const href = url.replace(/&amp;/g, '&');
        return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${url}</a>`;
    });
}

function renderList(items) {
    if (!items.length) {
        return '<li class="empty">暂无保存内容</li>';
    }

    return items.map(({ id, text }, index) => `<li><span class="index">${index + 1}</span><p>${linkify(text)}</p><button class="copy-button" type="button">复制</button><button class="delete-button" type="button" data-id="${escapeHtml(id)}">删除</button></li>`).join('');
}

function normalizeStorage(storage) {
    if (Object.values(StorageType).includes(storage)) {
        return storage;
    }

    throw new Error(`storage must be ${StorageType.MEMORY} or ${StorageType.FILE}`);
}

function loadTexts(storage, fileStoragePath) {
    if (storage !== StorageType.FILE || !fs.existsSync(fileStoragePath)) {
        return [];
    }

    let data;
    try {
        data = JSON.parse(fs.readFileSync(fileStoragePath, 'utf8') || '[]');
    } catch {
        return [];
    }

    if (!Array.isArray(data)) {
        return [];
    }

    const records = [];
    const ids = new Set();
    let migrated = false;
    for (const item of data) {
        const text = typeof item === 'string' ? item : item?.text;
        if (typeof text !== 'string') continue;
        let id = item.id;
        if (typeof id !== 'string' || !id || ids.has(id)) {
            id = randomUUID();
            migrated = true;
        }
        ids.add(id);
        records.push({ id, text });
        if (records.length === maxTextsLength) break;
    }
    if (migrated) saveTexts(storage, fileStoragePath, records);
    return records;
}

function saveTexts(storage, fileStoragePath, records) {
    if (storage !== StorageType.FILE) {
        return;
    }

    fs.writeFileSync(fileStoragePath, JSON.stringify(records, null, 2));
}

function snapshot(records) {
    return { texts: records.map(record => record.text), ids: records.map(record => record.id) };
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        let body = '';

        req.on('data', chunk => {
            body += chunk.toString();

            if (Buffer.byteLength(body) > textMaxBytes) {
                reject(new Error('Request body too large'));
                req.destroy();
            }
        });

        req.on('end', () => resolve(body));
        req.on('error', reject);
    });
}

function sendJson(res, statusCode, data) {
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
    });
    res.end(JSON.stringify(data));
}

function sendHtml(res, html) {
    res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
    });
    res.end(html);
}

function main(options = {}) {
    const port = options.port ?? 3000;
    const storage = normalizeStorage(options.storage || StorageType.MEMORY);
    const fileStoragePath = process.env.ZBOX_TEXT_STORAGE_PATH || path.join(os.tmpdir(), 'zbox-network-text.json');
    const records = loadTexts(storage, fileStoragePath);

    const server = http.createServer(async (req, res) => {
        const currentUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
        if (req.method === 'GET' && currentUrl.pathname === '/') {
            sendHtml(res, pageTemplate.replace('<!-- textListReplaceSymbol -->', () => renderList(records)));
            return;
        }

        if (req.method === 'GET' && currentUrl.pathname === '/texts') {
            sendJson(res, 200, snapshot(records));
            return;
        }

        if (req.method === 'POST' && currentUrl.pathname === '/save') {
            try {
                const body = await readBody(req);
                const data = JSON.parse(body || '{}');
                const text = typeof data.text === 'string' ? data.text.trim() : '';

                if (!text) {
                    sendJson(res, 400, { message: 'text is required' });
                    return;
                }

                records.unshift({ id: randomUUID(), text });
                if (records.length > maxTextsLength) records.pop();
                saveTexts(storage, fileStoragePath, records);
                sendJson(res, 200, snapshot(records));
            } catch (error) {
                sendJson(res, 400, { message: error.message });
            }

            return;
        }

        if (req.method === 'POST' && currentUrl.pathname === '/delete') {
            try {
                const body = await readBody(req);
                const data = JSON.parse(body || '{}');
                if (typeof data?.id !== 'string' || !data.id) {
                    sendJson(res, 400, { message: 'id is required' });
                    return;
                }
                const index = records.findIndex(record => record.id === data.id);
                if (index === -1) {
                    sendJson(res, 404, { message: 'text not found', ...snapshot(records) });
                    return;
                }

                records.splice(index, 1);
                saveTexts(storage, fileStoragePath, records);
                sendJson(res, 200, snapshot(records));
            } catch (error) {
                sendJson(res, 400, { message: error.message });
            }

            return;
        }

        res.writeHead(404, {
            'Content-Type': 'text/plain; charset=utf-8',
        });
        res.end('Not Found');
    });

    server.listen(port, () => {
        console.log(`Text 服务已启动，监听端口: ${port}`);
        console.log(`存储方式: ${storage}`);
        if (storage === StorageType.FILE) {
            console.log(`存储文件: ${fileStoragePath}`);
        }
        console.log(`访问地址: http://localhost:${port}`);
        getIps().forEach(ip => {
            console.log(`访问地址: http://${ip}:${port}`);
        });
    });

    return server;
}

module.exports = main;
