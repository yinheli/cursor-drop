/// <reference types="bun" />
import { describe, expect, test } from 'bun:test';

import { viewerActionsFor } from './messageActions';

describe('viewerActionsFor', () => {
  test('matches history row actions per status', () => {
    expect(viewerActionsFor('delivered')).toEqual(['edit', 'resend']);
    expect(viewerActionsFor('failed')).toEqual(['edit', 'retry']);
    expect(viewerActionsFor('pending')).toEqual([]);
  });
});
