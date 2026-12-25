import { test, expect } from '@playwright/test';

// test.describe('Controls Date', () => {
  test('fills a date input and verifies the selected value', async ({ page }) => {
await page.goto("https://vinothqaacademy.com/date-picker-calendar/");
await page.waitForLoadState("load");
    await page.locator("#dateCard").click();
   const month= await page.locator(".datepicker.datepicker .month-title");
   const countMonth= await month.count();

   for (let i=0;i<countMonth;i++){
        console.log("This is the month "+await month.nth(i).innerText())

   }
    await page.locator("#m0").locator("[data-ymd='2026-10-17']").click();   

  });
// });
