const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const cli = path.resolve(__dirname, '../../bin/zbox.js');
let root;

function scan(...args) {
    return spawnSync(process.execPath, [cli, 'file', 'duplicates', root, ...args], { encoding: 'utf8' });
}

function report(...args) {
    const result = scan('--json', ...args);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    return JSON.parse(result.stdout);
}

beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'zbox-duplicates-'));
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

test('groups matching content across folders, ranks duplicate bytes and counts hard links once', () => {
    const nested = path.join(root, 'nested');
    fs.mkdirSync(nested);
    const original = path.join(root, 'one');
    const copy = path.join(nested, 'copy');
    fs.writeFileSync(original, 'photo');
    fs.copyFileSync(original, copy);
    fs.linkSync(original, path.join(root, 'two-links'));
    fs.writeFileSync(path.join(root, 'same-size'), 'other');
    fs.symlinkSync(root, path.join(nested, 'cycle'), 'junction');
    for (const name of ['a', 'b', 'c']) fs.writeFileSync(path.join(root, name), 'abc');

    const { groups, totalDuplicateBytes } = report();
    expect(groups.map(group => group.duplicateBytes)).toEqual([6, 5]);
    expect(groups[1].files).toEqual([copy, original]);
    expect(totalDuplicateBytes).toBe(11);
    expect(report('--no-recursive').totalDuplicateBytes).toBe(6);
    expect(report('--min-size', '1KiB').groups).toEqual([]);
});

test('empty files are opt-in and an empty report is successful', () => {
    fs.writeFileSync(path.join(root, 'one'), '');
    fs.writeFileSync(path.join(root, 'two'), '');
    expect(scan().stdout).toContain('共 0 组重复文件');
    expect(report('--min-size', '0').groups).toHaveLength(1);
});

test('invalid sizes fail with a diagnostic instead of a partial JSON report', () => {
    const result = scan('--min-size', '-10', '--json');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('--min-size');
    expect(result.stdout).toBe('');
});
