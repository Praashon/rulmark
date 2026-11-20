import { describe, expect, it } from 'vitest';
import { DEFAULT_USER_SETTINGS, EDITORIAL_SWATCHES } from '@rulmark/shared';

describe('web workspace foundation smoke test', () => {
  it('resolves shared defaults and swatches', () => {
    expect(EDITORIAL_SWATCHES).toHaveLength(6);
    expect(DEFAULT_USER_SETTINGS.highlighting.defaultColorPresetId).toBe(
      'amber',
    );
  });
});
