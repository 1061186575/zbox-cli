const axios = require('axios');
const scanDevice = require('../../src/net/scanDevice');

jest.mock('axios', () => ({ get: jest.fn() }));

test('reports HTTP responses regardless of status, but not refused or timed-out connections', async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const statuses = [200, 302, 401, 404, 500];
    axios.get.mockImplementation(async (url, options) => {
        const hostNumber = Number(new URL(url).hostname.split('.').pop());
        const status = statuses[hostNumber - 1];
        if (!status) throw new Error(hostNumber === 6 ? 'ECONNREFUSED' : 'ETIMEDOUT');
        if (!options.validateStatus(status)) throw new Error(`HTTP ${status}`);
        return { status };
    });
    try {
        await scanDevice({ prefix: '192.0.2', ports: '80' });
        const discoveries = log.mock.calls.map(([message]) => message).filter(message => message.startsWith('[发现 HTTP 服务]'));
        expect(discoveries.sort()).toEqual(statuses.map((status, index) => `[发现 HTTP 服务] http://192.0.2.${index + 1}:80 (HTTP ${status})`));
        expect(axios.get).toHaveBeenCalledWith('http://192.0.2.2:80', expect.objectContaining({ maxRedirects: 0, proxy: false }));
    } finally {
        log.mockRestore();
    }
});
