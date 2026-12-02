import { describe, expect, it } from 'vitest';
import { safeReturnTo } from '@client/pages/Login.js';
import { validActionsFor } from '@server/http/table.routes.js';
import type { TableState } from '@shared/table-types.js';

describe('table action regressions', () => {
  it('offers Check when the current actor owes no chips', () => {
    const state = {
      hand: { actorSeat: 0, currentBet: 20, minRaise: 20 },
      seats: [{ userId: 'alice', bet: 20, stack: 480 }],
    } as unknown as TableState;

    expect(validActionsFor(state, 'alice')).toContain('check');
  });

  it('does not offer Check when the current actor must call', () => {
    const state = {
      hand: { actorSeat: 0, currentBet: 20, minRaise: 20 },
      seats: [{ userId: 'alice', bet: 10, stack: 490 }],
    } as unknown as TableState;

    expect(validActionsFor(state, 'alice')).not.toContain('check');
  });
});

describe('post-login return target', () => {
  it('keeps an invited table path so login returns to that table', () => {
    expect(safeReturnTo('/tables/table-123?invite=abc#seat')).toBe(
      '/tables/table-123?invite=abc#seat',
    );
  });

  it('rejects an external redirect target', () => {
    expect(safeReturnTo('//attacker.example')).toBe('/');
    expect(safeReturnTo('https://attacker.example')).toBe('/');
  });
});
