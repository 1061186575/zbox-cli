const fs = require('fs').promises;
const path = require('path');
const { getAllFilePaths } = require('../utils');
const { calculateFileSha256 } = require('./sha256');

const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];

function parseSize(value) {
    const match = /^(\d+)\s*(B|KiB|MiB|GiB|TiB)?$/i.exec(value.trim());
    if (match) {
        const index = units.findIndex(unit => unit.toLowerCase() === (match[2] || 'B').toLowerCase());
        const bytes = Number(match[1]) * 1024 ** index;
        if (Number.isSafeInteger(bytes)) return bytes;
    }
    throw new Error('--min-size 需要非负整数和可选单位，例如 0、512KiB 或 10MiB');
}

function formatSize(bytes) {
    let index = 0;
    while (bytes >= 1024 && index < units.length - 1) {
        bytes /= 1024;
        index++;
    }
    return `${Number(bytes.toFixed(2))} ${units[index]}`;
}

function addToGroup(groups, key, filePath) {
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(filePath);
}

async function findDuplicates(directory, recursive, minSize) {
    const root = path.resolve(directory);
    if (!(await fs.lstat(root)).isDirectory()) throw new Error(`需要目录路径：${root}`);

    const bySize = new Map();
    const hardLinks = new Set();
    const paths = await getAllFilePaths(root, recursive);
    for (const filePath of paths.sort()) {
        const stats = await fs.lstat(filePath, { bigint: true });
        if (!stats.isFile() || stats.size < minSize) continue;
        if (stats.nlink > 1n) {
            const identity = `${stats.dev}:${stats.ino}`;
            if (hardLinks.has(identity)) continue;
            hardLinks.add(identity);
        }
        addToGroup(bySize, Number(stats.size), filePath);
    }

    const groups = [];
    let totalDuplicateBytes = 0;
    for (const [sizeBytes, candidates] of bySize) {
        if (candidates.length < 2) continue;
        const byHash = new Map();
        for (const filePath of candidates) {
            addToGroup(byHash, await calculateFileSha256(filePath), filePath);
        }
        for (const [sha256, files] of byHash) {
            if (files.length < 2) continue;
            const duplicateBytes = sizeBytes * (files.length - 1);
            totalDuplicateBytes += duplicateBytes;
            groups.push({ sha256, sizeBytes, duplicateBytes, files });
        }
    }
    groups.sort((first, second) => second.duplicateBytes - first.duplicateBytes);
    return { groups, totalDuplicateBytes };
}

module.exports = async function duplicates(directory, options) {
    try {
        const report = await findDuplicates(directory, options.recursive, parseSize(options.minSize));
        if (options.json) {
            console.log(JSON.stringify(report, null, 2));
            return;
        }
        for (const group of report.groups) {
            console.log(`${group.files.length} 个相同文件，每个 ${formatSize(group.sizeBytes)}`);
            for (const file of group.files) console.log(`  ${file}`);
        }
        console.log(`共 ${report.groups.length} 组重复文件，多余副本合计 ${formatSize(report.totalDuplicateBytes)}`);
    } catch (error) {
        console.error(`重复文件扫描失败：${error.message}`);
        process.exitCode = 1;
    }
};
