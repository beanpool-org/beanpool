import { describe, expect, it } from 'vitest';
import { postRulesFor } from '../features.js';

describe('postRulesFor', () => {
    // No offerFirst anywhere: the old "Offer first" block went (Marty, 5 Dec 2026, D1); the node's needCheck decides a Need.
    it('keeps every rule where Beans are on (a local community)', () => {
        expect(postRulesFor(true)).toEqual({ profilePhoto: true, needPhoto: true });
    });
    it('drops profilePhoto where Beans are off (the global node), keeping needPhoto', () => {
        expect(postRulesFor(false)).toEqual({ profilePhoto: false, needPhoto: true });
    });
});
