const mockSecretQuestion = jest.fn();
const mockFormatDateTime = jest.fn();

jest.mock('../../src/utils', () => ({
    secretQuestion: mockSecretQuestion,
    formatDateTime: mockFormatDateTime
}));

const totpCommand = require('../../src/crypto/totp');

describe('TOTP Command', () => {
    const REAL_DATE_NOW = Date.now;
    const RFC_BASE32_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

    beforeEach(() => {
        jest.clearAllMocks();
        console.log = jest.fn();
        console.error = jest.fn();
        mockFormatDateTime.mockReturnValue('2026-01-01 00:00:00');
    });

    afterEach(() => {
        Date.now = REAL_DATE_NOW;
    });

    test('should generate expected TOTP code from RFC 6238 test vector', async () => {
        // RFC 6238 (SHA1, step=30, digits=8): T=59 => 94287082
        Date.now = jest.fn(() => 59 * 1000);
        mockSecretQuestion.mockResolvedValue(RFC_BASE32_SECRET);

        const code = await totpCommand({
            step: 30,
            digits: 8
        });

        expect(code).toBe('94287082');
        expect(mockSecretQuestion).toHaveBeenCalledWith('Please enter your secret key (base32): ');
        expect(console.log).toHaveBeenCalledWith('\nTOTP code:', '94287082');
    });

    test.each(['whitespace!', '', '===', 'A', 'ABC', 'M=Y', 'MY=', 'MY=======', 'MZ======', 'A1'])('should reject invalid Base32: %j', async secret => {
        mockSecretQuestion.mockResolvedValue(secret);
        await expect(totpCommand()).rejects.toThrow('Base32');
        expect(console.log).not.toHaveBeenCalled();
    });

    test.each(['my======', 'my', 'MZXQ====', 'MZXW6===', 'MZXW6YQ='])('should accept valid Base32: %s', async secret => {
        Date.now = jest.fn(() => 59000);
        mockSecretQuestion.mockResolvedValueOnce(secret).mockResolvedValueOnce(secret.toUpperCase().replace(/=+$/, ''));
        const code = await totpCommand({ step: '30', digits: '7' });
        expect(code).toMatch(/^\d{7}$/);
        expect(await totpCommand({ digits: 7 })).toBe(code);
    });

    test.each([
        ['step', '0'], ['step', '-1'], ['step', '1.5'], ['step', '30s'], ['step', '9007199254740992'],
        ['digits', '0'], ['digits', '5'], ['digits', '9'], ['digits', '6.5'], ['digits', '6x']
    ])('should reject --%s %s before prompting', async (option, value) => {
        await expect(totpCommand({ [option]: value })).rejects.toThrow(`--${option}`);
        expect(mockSecretQuestion).not.toHaveBeenCalled();
    });

    test('should generate 6-digit TOTP code', async () => {
        // RFC 6238 (SHA1): T=59 时 8 位是 94287082，6 位应为 287082
        Date.now = jest.fn(() => 59 * 1000);
        mockSecretQuestion.mockResolvedValue(RFC_BASE32_SECRET);

        const code = await totpCommand({
            step: 30,
            digits: 6
        });

        expect(code).toBe('287082');
        expect(code).toHaveLength(6);
        expect(console.log).toHaveBeenCalledWith('\nTOTP code:', '287082');
    });
});
