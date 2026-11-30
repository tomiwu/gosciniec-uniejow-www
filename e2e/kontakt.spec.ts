import { expect, test } from '@playwright/test';
import { dismissConsentBar } from './helpers/consent';

/*
 * Issue #87: the contact items on /kontakt/ share one vertical gap.
 * The items are the sales e-mail line, the address, the phone, the e-mail and the "Zadzwoń"
 * button. The projects run this test at 390 px and at 1280 px.
 */
test('contact items and the call button use one equal vertical gap', async ({ page }) => {
  await page.goto('/kontakt/');
  await dismissConsentBar(page);

  const result = await page.evaluate(() => {
    const items = [...document.querySelectorAll<HTMLElement>('[data-contact-item]')];
    const boxes = items.map((el) => {
      const r = el.getBoundingClientRect();
      return { name: (el.textContent ?? '').trim().slice(0, 24), top: r.top, bottom: r.bottom };
    });
    const token = document.createElement('div');
    token.style.cssText = 'position:absolute;visibility:hidden;height:var(--space-4)';
    document.body.append(token);
    const expectedGap = token.getBoundingClientRect().height;
    token.remove();
    return { boxes, expectedGap };
  });

  // Sales line, address, phone, e-mail and the button.
  expect(result.boxes).toHaveLength(5);
  expect(result.expectedGap).toBeGreaterThan(0);
  for (let i = 1; i < result.boxes.length; i++) {
    const gap = result.boxes[i]!.top - result.boxes[i - 1]!.bottom;
    expect(
      Math.abs(gap - result.expectedGap),
      `gap before "${result.boxes[i]!.name}" is ${gap} px`,
    ).toBeLessThanOrEqual(1);
  }
});

test('phone and e-mail links keep a target of at least 24 px', async ({ page }) => {
  await page.goto('/kontakt/');
  await dismissConsentBar(page);
  const links = page.locator('main address.nap a');
  await expect(links).toHaveCount(2);
  for (const link of await links.all()) {
    const box = (await link.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(24);
  }
});

/*
 * Issue #89: on a wide screen the contact data and the form stand side by side.
 * On a phone the layout stays one column.
 */
test('wide screen: contact data and form fill two columns beside the consent card', async ({
  page,
}) => {
  const wide = (page.viewportSize()?.width ?? 0) >= 1024;

  await page.goto('/kontakt/');
  const banner = page.locator('#cc-main .cm');
  await expect(banner).toBeVisible({ timeout: 20_000 });

  const boxes = await page.evaluate(() => {
    const rect = (selector: string) => {
      const r = document.querySelector(selector)?.getBoundingClientRect();
      return r ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom } : null;
    };
    return {
      info: rect('.page-split__info'),
      form: rect('.page-split__form'),
      card: rect('#cc-main .cm'),
      viewport: { width: window.innerWidth, height: window.innerHeight },
    };
  });
  expect(boxes.info).not.toBeNull();
  expect(boxes.form).not.toBeNull();
  const { info, form, card, viewport } = boxes;

  if (!wide) {
    // One column: the form is below the contact data and has the same left edge.
    expect(form!.top).toBeGreaterThanOrEqual(info!.bottom - 1);
    expect(Math.abs(form!.left - info!.left)).toBeLessThanOrEqual(1);
    return;
  }

  // Two columns: same top, form to the right, both on the first screen.
  expect(form!.left).toBeGreaterThanOrEqual(info!.right);
  expect(Math.abs(form!.top - info!.top)).toBeLessThanOrEqual(1);
  expect(form!.top).toBeLessThan(viewport.height / 2);
  // The right column is not empty: it reaches the right half of the screen.
  expect(form!.right).toBeGreaterThan(viewport.width * 0.6);
  // The consent card does not cover the content, with the banner open.
  expect(card).not.toBeNull();
  expect(Math.max(info!.right, form!.right)).toBeLessThanOrEqual(card!.left);
});

/*
 * Issue #92: on a 1280 px screen the two columns use the content width, the headings stay on
 * one line and the gap under the h1 is small. Checked with the consent card open and closed.
 */
for (const state of ['card open', 'card closed'] as const) {
  test(`wide screen, ${state}: columns fill the width and headings stay on one line`, async ({
    page,
  }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 1024, 'Desktop layout only.');
    await page.goto('/kontakt/');
    await expect(page.locator('#cc-main .cm')).toBeVisible({ timeout: 20_000 });
    if (state === 'card closed') {
      await dismissConsentBar(page);
      await expect(page.locator('#cc-main .cm')).toBeHidden();
    }

    const m = await page.evaluate(() => {
      const rect = (selector: string) => {
        const r = document.querySelector(selector)!.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width };
      };
      const textLines = (el: HTMLElement) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        // One text node per JSX part can yield several rects. Count lines by top edge.
        const tops = [...range.getClientRects()].map((r) => Math.round(r.top));
        return new Set(tops).size;
      };
      const lines = [...document.querySelectorAll<HTMLElement>('.page-split h2')].map((h) => {
        const cs = getComputedStyle(h);
        return {
          text: h.textContent,
          height: h.getBoundingClientRect().height,
          lineHeight: parseFloat(cs.lineHeight),
          fontSize: parseFloat(cs.fontSize),
          wordSpacing: cs.wordSpacing,
          letterSpacing: cs.letterSpacing,
        };
      });
      const phones = [...document.querySelectorAll<HTMLElement>('main a[href^="tel:"]')].map(
        (a) => ({
          text: a.textContent?.trim(),
          lines: textLines(a),
        }),
      );
      const card = document.querySelector('#cc-main .cm');
      const cardBox = card && card.getBoundingClientRect().width > 0 ? rect('#cc-main .cm') : null;
      return {
        h1: rect('.page > h1'),
        info: rect('.page-split__info'),
        form: rect('.page-split__form'),
        split: rect('.page-split'),
        page: rect('.page--split'),
        lines,
        phones,
        card: cardBox,
      };
    });

    // Headings stay on one line, at 1.75–2 rem, with open word-spacing.
    expect(m.lines.length).toBeGreaterThanOrEqual(4);
    for (const l of m.lines) {
      expect(l.height, `"${l.text}" wraps`).toBeLessThanOrEqual(l.lineHeight * 1.2);
      expect(l.fontSize, `"${l.text}" font-size`).toBeGreaterThanOrEqual(28);
      expect(l.fontSize, `"${l.text}" font-size`).toBeLessThanOrEqual(32);
      // 0.08 em of 2 rem is 2.56 px. Accept a small rounding range.
      expect(parseFloat(l.wordSpacing), `"${l.text}" word-spacing`).toBeGreaterThanOrEqual(2);
    }
    // Phone numbers stay on one line, including the number in the last paragraph.
    expect(m.phones.length).toBeGreaterThanOrEqual(2);
    for (const p of m.phones) {
      expect(p.lines, `"${p.text}" wraps`).toBe(1);
    }
    // The space under the h1 is small.
    expect(m.split.top - m.h1.bottom).toBeLessThanOrEqual(24);
    // The columns fill the content width. The form is the wider column (about 5/7).
    expect(Math.abs(m.info.left - m.page.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(m.form.right - m.page.right)).toBeLessThanOrEqual(1);
    expect(m.form.width).toBeGreaterThan(m.info.width * 1.2);
    expect(m.info.width).toBeGreaterThanOrEqual(340);
    if (state === 'card open') {
      expect(m.card).not.toBeNull();
      expect(m.form.right).toBeLessThanOrEqual(m.card!.left);
    } else {
      expect(m.form.right).toBeGreaterThan(1280 - 80);
    }
  });
}

test('the page has no horizontal scroll after the banner is closed', async ({ page }) => {
  await page.goto('/kontakt/');
  await dismissConsentBar(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
