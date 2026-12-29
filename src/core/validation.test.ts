import { emailSchema, inviteRoleSchema, passwordSchema } from './validation';

describe('validation', () => {
  it('normalizes emails (trim, lowercase)', () => {
    expect(emailSchema.parse('  Foo@Example.COM ')).toBe('foo@example.com');
  });

  it.each(['', 'nope', 'a@', `${'a'.repeat(250)}@x.fr`])('rejects invalid email %#', (v) => {
    expect(() => emailSchema.parse(v)).toThrow();
  });

  it('requires passwords of at least 8 characters', () => {
    expect(() => passwordSchema.parse('short')).toThrow();
    expect(passwordSchema.parse('longenough')).toBe('longenough');
  });

  it('only allows inviting editors or viewers (never owners)', () => {
    expect(inviteRoleSchema.parse('editor')).toBe('editor');
    expect(() => inviteRoleSchema.parse('owner')).toThrow();
  });
});
