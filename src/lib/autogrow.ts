/**
 * Titelfeld als einzeiliges Textfeld, das bei langem Text in die Höhe wächst statt den Text abzuschneiden.
 * Enter macht keinen Zeilenumbruch (und schickt nichts ab); eingefügte Umbrüche werden zu Leerzeichen.
 * Gebrauch: <textarea rows="1" use:autogrow={wert}>; der Parameter lässt die Höhe neu anpassen, wenn sich
 * der Wert von außen ändert.
 */
import type { Action } from 'svelte/action';

export const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ');

export const autogrow: Action<HTMLTextAreaElement, unknown> = (el) => {
    el.style.resize = 'none';
    el.style.overflow = 'hidden';
    const fit = () => {
        el.style.height = 'auto';
        el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
    };
    const onInput = () => {
        if (/[\r\n]/.test(el.value)) {
            el.value = oneLine(el.value);
            el.dispatchEvent(new Event('input', { bubbles: true }));
            return;
        }
        fit();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Enter') e.preventDefault(); };
    el.addEventListener('input', onInput);
    el.addEventListener('keydown', onKey);
    window.addEventListener('resize', fit);
    requestAnimationFrame(fit);
    return {
        update: () => requestAnimationFrame(fit),
        destroy() {
            el.removeEventListener('input', onInput);
            el.removeEventListener('keydown', onKey);
            window.removeEventListener('resize', fit);
        },
    };
};
