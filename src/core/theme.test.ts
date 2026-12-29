import { themeFor } from './theme';

describe('themeFor', () => {
  it('returns the dark palette for dark mode', () => {
    expect(themeFor('dark').bg).not.toBe(themeFor('light').bg);
  });

  it('defaults to light when the scheme is unknown', () => {
    expect(themeFor(null)).toEqual(themeFor('light'));
    expect(themeFor(undefined)).toEqual(themeFor('light'));
  });

  it('defines the same keys in both palettes', () => {
    expect(Object.keys(themeFor('dark')).sort()).toEqual(Object.keys(themeFor('light')).sort());
  });
});
