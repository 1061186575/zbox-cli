const fs = require('fs');
const os = require('os');
const path = require('path');
const { once } = require('events');
const createServer = require('../../src/net/text');

jest.mock('../../src/utils', () => ({ getIps: () => [] }));

describe('text service', () => {
    const originalPath = process.env.ZBOX_TEXT_STORAGE_PATH;
    let directory;
    let storagePath;
    let server;

    async function start(storage = 'memory') {
        server = createServer({ port: 0, storage });
        await once(server, 'listening');
    }

    async function stop() {
        if (server?.listening) await new Promise(resolve => server.close(resolve));
    }

    function request(route, payload) {
        const url = `http://127.0.0.1:${server.address().port}${route}`;
        return fetch(url, payload === undefined ? {} : {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
        });
    }

    async function save(text) {
        const response = await request('/save', { text });
        expect(response.status).toBe(200);
        return response.json();
    }

    beforeEach(() => {
        directory = fs.mkdtempSync(path.join(os.tmpdir(), 'zbox-text-test-'));
        storagePath = path.join(directory, 'texts.json');
        process.env.ZBOX_TEXT_STORAGE_PATH = storagePath;
        jest.spyOn(console, 'log').mockImplementation(() => {});
    });

    afterEach(async () => {
        await stop();
        if (originalPath === undefined) delete process.env.ZBOX_TEXT_STORAGE_PATH;
        else process.env.ZBOX_TEXT_STORAGE_PATH = originalPath;
        fs.rmSync(directory, { recursive: true, force: true });
        jest.restoreAllMocks();
    });

    test('serves an empty list, rejects blank text and returns 404 for unknown routes', async () => {
        await start();
        expect(await (await request('/')).text()).toContain('暂无保存内容');
        expect((await request('/save', { text: '  ' })).status).toBe(400);
        expect(await (await request('/texts')).json()).toEqual({ texts: [], ids: [] });
        expect((await request('/unknown')).status).toBe(404);
    });

    test('a stale page deletes only its selected record, even with identical text', async () => {
        await start();
        const { ids: [originalId] } = await save('same <text>');
        const page = await (await request('/')).text();
        expect(page).toContain(`data-id="${originalId}"`);
        expect(page).toContain('same &lt;text&gt;');
        const { ids: [newId] } = await save('same <text>');
        expect(newId).not.toBe(originalId);
        const response = await request('/delete', { id: originalId });
        expect(response.status).toBe(200);
        const remaining = { texts: ['same <text>'], ids: [newId] };
        expect(await response.json()).toEqual(remaining);
        expect((await request('/delete', { id: originalId })).status).toBe(404);
        expect((await request('/delete', { index: 0 })).status).toBe(400);
        expect(await (await request('/texts')).json()).toEqual(remaining);
    });

    test('recovers legacy strings with stable IDs and persists deletions across restarts', async () => {
        fs.writeFileSync(storagePath, JSON.stringify(['one', 'two']));
        await start('file');
        const initial = await (await request('/texts')).json();
        expect(initial.texts).toEqual(['one', 'two']);
        expect(new Set(initial.ids).size).toBe(2);
        await stop();
        await start('file');
        expect(await (await request('/texts')).json()).toEqual(initial);
        expect((await request('/delete', { id: initial.ids[0] })).status).toBe(200);
        await stop();
        await start('file');
        expect(await (await request('/texts')).json()).toEqual({ texts: ['two'], ids: [initial.ids[1]] });
    });

    test('memory records belong to one server and never touch the storage file', async () => {
        await start();
        await save('temporary');
        await stop();
        await start();
        expect(await (await request('/texts')).json()).toEqual({ texts: [], ids: [] });
        expect(fs.existsSync(storagePath)).toBe(false);
    });

    test('rejects unknown storage modes', () => {
        expect(() => createServer({ storage: 'invalid' })).toThrow('storage must be memory or file');
    });
});
