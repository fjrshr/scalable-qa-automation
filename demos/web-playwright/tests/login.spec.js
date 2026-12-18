import { test, expect } from '@playwright/test';

async function attachSnap(page, testInfo, name) {
  const buf = await page.screenshot({ fullPage: false });
  await testInfo.attach(name, { body: buf, contentType: 'image/png' });
}

test.describe('SauceDemo E2E Suite', () => {
  test('SAUCE-WEB-001 | Negative Login — Locked-Out User & Invalid Password', async ({ page }, testInfo) => {
    await test.step('Open SauceDemo login page', async () => {
      await page.goto('/', { waitUntil: 'load' });
      await expect(page.getByTestId('login-button')).toBeVisible();
    });

    await test.step('Submit locked_out_user credentials and verify lockout message', async () => {
      await page.getByTestId('username').fill('locked_out_user');
      await page.getByTestId('password').fill('secret_sauce');
      await page.getByTestId('login-button').click();
      await expect(page.getByTestId('error')).toContainText('Sorry, this user has been locked out');
      await attachSnap(page, testInfo, 'VAL_01_locked_out_error.png');
    });

    await test.step('Submit invalid password and verify mismatch error', async () => {
      await page.getByTestId('username').fill('standard_user');
      await page.getByTestId('password').fill('wrong_password');
      await page.getByTestId('login-button').click();
      await expect(page.getByTestId('error')).toContainText('Username and password do not match');
      await attachSnap(page, testInfo, 'VAL_02_invalid_password_error.png');
    });
  });

  test('SAUCE-WEB-002 | Login & Catalog Sorting (Price Low to High)', async ({ page }, testInfo) => {
    await test.step('Authenticate with standard_user', async () => {
      await page.goto('/', { waitUntil: 'load' });
      await page.getByTestId('username').fill('standard_user');
      await page.getByTestId('password').fill('secret_sauce');
      await page.getByTestId('login-button').click();
      await expect(page).toHaveURL(/\/inventory\.html$/);
      await expect(page.locator('.inventory_item')).toHaveCount(6);
    });

    await test.step('Sort inventory Low-to-High and validate ascending price order', async () => {
      await page.getByTestId('product-sort-container').selectOption('lohi');
      const priceTexts = await page.locator('.inventory_item_price').allInnerTexts();
      const prices = priceTexts.map(t => parseFloat(t.replace('$', '').trim()));
      const sorted = [...prices].sort((a, b) => a - b);
      expect(prices).toEqual(sorted);
      await attachSnap(page, testInfo, 'VAL_01_inventory_sorted_lohi.png');
    });
  });

  test('SAUCE-WEB-003 | End-to-End Cart & Checkout Confirmation', async ({ page }, testInfo) => {
    await test.step('Login and add 2 products to shopping cart', async () => {
      await page.goto('/', { waitUntil: 'load' });
      await page.getByTestId('username').fill('standard_user');
      await page.getByTestId('password').fill('secret_sauce');
      await page.getByTestId('login-button').click();
      await expect(page).toHaveURL(/\/inventory\.html$/);

      const addButtons = page.locator('button[data-test^="add-to-cart-"]');
      await addButtons.nth(0).click();
      await addButtons.nth(0).click();
      await expect(page.locator('.shopping_cart_badge')).toHaveText('2');
    });

    await test.step('Verify cart items and complete shipping details', async () => {
      await page.locator('.shopping_cart_link').click();
      await expect(page).toHaveURL(/\/cart\.html$/);
      await expect(page.locator('.cart_item')).toHaveCount(2);
      await attachSnap(page, testInfo, 'VAL_01_cart_2_items.png');

      await page.getByTestId('checkout').click();
      await expect(page).toHaveURL(/\/checkout-step-one\.html$/);
      await page.getByTestId('firstName').fill('Alex');
      await page.getByTestId('lastName').fill('QA');
      await page.getByTestId('postalCode').fill('12190');
      await page.getByTestId('continue').click();
    });

    await test.step('Verify checkout overview and confirm order completion', async () => {
      await expect(page).toHaveURL(/\/checkout-step-two\.html$/);
      await expect(page.locator('.summary_total_label')).toBeVisible();
      await attachSnap(page, testInfo, 'VAL_02_checkout_overview.png');

      await page.getByTestId('finish').click();
      await expect(page).toHaveURL(/\/checkout-complete\.html$/);
      await expect(page.locator('.complete-header')).toContainText('Thank you for your order!');
      await attachSnap(page, testInfo, 'VAL_03_order_confirmed.png');
    });
  });

  test('SAUCE-WEB-004 | Session Logout & Access Guard', async ({ page }, testInfo) => {
    await test.step('Login to inventory page', async () => {
      await page.goto('/', { waitUntil: 'load' });
      await page.getByTestId('username').fill('standard_user');
      await page.getByTestId('password').fill('secret_sauce');
      await page.getByTestId('login-button').click();
      await expect(page).toHaveURL(/\/inventory\.html$/);
    });

    await test.step('Open sidebar menu, click Logout, and verify return to login screen', async () => {
      await page.locator('#react-burger-menu-btn').click();
      await page.locator('#logout_sidebar_link').click();
      await expect(page.getByTestId('login-button')).toBeVisible();
      await attachSnap(page, testInfo, 'VAL_01_logged_out.png');
    });
  });
});
