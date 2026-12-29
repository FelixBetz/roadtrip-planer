// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDark, nextTheme, parseTheme, themeLabel, THEME_COLOR } from './theme.js';

test('auto follows the system, light and dark override it', () => {
    assert.equal(isDark('auto', true), true);
    assert.equal(isDark('auto', false), false);
    assert.equal(isDark('light', true), false);
    assert.equal(isDark('dark', false), true);
});

test('the switch cycles automatic, light, dark', () => {
    assert.equal(nextTheme('auto'), 'light');
    assert.equal(nextTheme('light'), 'dark');
    assert.equal(nextTheme('dark'), 'auto');
    assert.match(themeLabel('auto'), /Automatisch/);
});

test('unknown stored values fall back to automatic', () => {
    assert.equal(parseTheme(null), 'auto');
    assert.equal(parseTheme('blue'), 'auto');
    assert.equal(parseTheme('dark'), 'dark');
});

test('the browser bar colour matches the mode', () => {
    assert.notEqual(THEME_COLOR.light, THEME_COLOR.dark);
});
