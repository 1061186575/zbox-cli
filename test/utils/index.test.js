const fs = require('fs');
const os = require('os');
const path = require('path');
const { PassThrough } = require('stream');
const { getAllFilePaths, secretQuestion } = require('../../src/utils');

describe('secretQuestion', () => {
    test('keeps edits hidden and returns the edited password', async () => {
        const input = new PassThrough();
        input.isTTY = true;
        const output = new PassThrough();
        let displayed = '';
        output.on('data', chunk => { displayed += chunk; });

        const answer = secretQuestion('Password: ', input, output);
        input.write('secrex');
        expect(displayed).toBe('Password: ');
        input.write('\x7f');
        expect(displayed).toBe('Password: ');
        input.end('t\r');

        await expect(answer).resolves.toBe('secret');
        expect(displayed).toBe('Password: \n');
    });
});

describe('getAllFilePaths', () => {
    let tempPath;

    beforeEach(() => {
        tempPath = fs.mkdtempSync(path.join(os.tmpdir(), 'zbox-files-'));
        fs.writeFileSync(path.join(tempPath, 'root.jpg'), 'root');
        fs.mkdirSync(path.join(tempPath, 'child'));
        fs.writeFileSync(path.join(tempPath, 'child', 'child.mp4'), 'child');
    });

    afterEach(() => {
        fs.rmSync(tempPath, { recursive: true, force: true });
    });

    test('reads nested files recursively by default', async () => {
        const files = await getAllFilePaths(tempPath);

        expect(files).toEqual(expect.arrayContaining([
            path.join(tempPath, 'root.jpg'),
            path.join(tempPath, 'child', 'child.mp4')
        ]));
    });

    test('can disable recursive reading', async () => {
        await expect(getAllFilePaths(tempPath, false)).resolves.toEqual([
            path.join(tempPath, 'root.jpg')
        ]);
    });
});
