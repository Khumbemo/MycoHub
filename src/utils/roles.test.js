import { describe, expect, it } from 'vitest';
import { roleAtLeast, roleFromProfile } from './roles';

describe('roleFromProfile', () => {
  it('reads a valid role', () => {
    expect(roleFromProfile({ role: 'IDENTIFIER' })).toBe('IDENTIFIER');
    expect(roleFromProfile({ role: 'ADMIN' })).toBe('ADMIN');
  });

  it('falls back to COLLECTOR for a missing profile or unknown role', () => {
    expect(roleFromProfile(undefined)).toBe('COLLECTOR');
    expect(roleFromProfile({})).toBe('COLLECTOR');
    expect(roleFromProfile({ role: 'SUPERUSER' })).toBe('COLLECTOR');
    expect(roleFromProfile({ role: 3 })).toBe('COLLECTOR');
  });
});

describe('roleAtLeast', () => {
  it('orders COLLECTOR < IDENTIFIER < CURATOR < ADMIN', () => {
    expect(roleAtLeast('IDENTIFIER', 'IDENTIFIER')).toBe(true);
    expect(roleAtLeast('CURATOR', 'IDENTIFIER')).toBe(true);
    expect(roleAtLeast('COLLECTOR', 'IDENTIFIER')).toBe(false);
    expect(roleAtLeast(undefined, 'COLLECTOR')).toBe(false);
  });
});
