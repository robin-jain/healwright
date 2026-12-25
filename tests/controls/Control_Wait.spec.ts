import {test , expect } from '@playwright/test';

test("Test case for wait", async({page})=>{

    await page.goto("https://vinothqaacademy.com/wait-statement/");
    await page.waitForLoadState("load");
    // await page.locator("text()='Click Me To View Text Box']").click()
    // await page.getByRole("button",{ name :"Click Me To View Text Box"}).click()
   
     await page.getByText("Click Me To View Text Box").click()
//    await page.locator("//*[text()='Click Me To View Text Box']").click();
    await page.locator("[placeholder='Enter First Name']").fill("Test")
    await page.waitForTimeout(2000)

})

