import { afterEach, describe, expect, it } from 'vitest';
import { installNumericInputInteractions } from './numericInputInteractions';

describe('numeric input interactions', () => {
  let uninstall;
  afterEach(() => {
    uninstall?.();
    document.body.replaceChildren();
  });

  it('blocks wheel and arrow stepping on a focused number input', () => {
    const input = document.createElement('input');
    input.type = 'number';
    input.value = '16000.25';
    document.body.append(input);
    input.focus();
    uninstall = installNumericInputInteractions();
    expect(input.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true }))).toBe(false);
    expect(input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }))).toBe(false);
    expect(input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))).toBe(false);
    expect(input.value).toBe('16000.25');
    expect(input.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true, cancelable: true }))).toBe(true);
  });

  it('leaves ordinary scrolling alone', () => {
    uninstall = installNumericInputInteractions();
    expect(document.body.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true }))).toBe(true);
  });
});
