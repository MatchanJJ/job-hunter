import { expect, it } from 'vitest';
import { VERSION } from './index';

it('exports a version', () => expect(VERSION).toBe('0.1.0'));
