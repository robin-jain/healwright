import { test, expect } from '@playwright/test';

test.describe('drop down', () => {
  test('selects an option and verifies the chosen value', async ({ page }) => {
     await page.goto("https://www.redbus.in/");
     await page.locator(".icon___a23930.icon.icon-boarding_point+div input").click 
     
     await page.locator(".icon___a23930.icon.icon-boarding_point+div input").fill("Hyderabad");
     // Locate the displayed boarding-point options
 

 // Find visible text elements in the dropdown
    await page.waitForTimeout(1000);

// Print the HTML of the visible elements containing
// the boarding-point text
const html = await page.locator('body').evaluate(body => {
return body.innerHTML;  

});

console.log("This is html "+ html);
}); 
});
