import { expect, it } from 'vitest';
import { withoutPort } from './rateLimits.ts';

it('counts a client once, whatever port its proxy reports', () => {
  expect(withoutPort('203.0.113.9:50123')).toBe('203.0.113.9');
  expect(withoutPort('[2001:db8::1]:50123')).toBe('2001:db8::1');
  expect(withoutPort('203.0.113.9')).toBe('203.0.113.9');
  expect(withoutPort('2001:db8::1')).toBe('2001:db8::1');
});
