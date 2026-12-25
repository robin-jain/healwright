import { test, expect } from '@playwright/test';

test.describe('Control DropDown', () => {
  test('selects an option and verifies the chosen value', async ({ page }) => {
    await page.goto("https://testautomationpractice.blogspot.com/");

    
    const select = await page.locator('#country');
    await console.log("all countries text contains from textContent  ------: " + await select.textContent());
    await console.log("all countries list are:allTextContents  " + await select.allTextContents());

     const allOptions =await select.allTextContents();
            for (const x of allOptions) {
                if  (x.trim() === 'Canada')    {
                    await console.log("Canada is present in the list");
                            }            }


    await select.selectOption('canada');

    await expect(select).toHaveValue('canada');
    await expect(page.locator('#country option:checked')).toHaveText('Canada');

// -------------------------------------bootstrap------------------------------------
    await page.goto("https://www.playwrightautomation.com/practice.html?utm_source=chatgpt.com#section-bootstrap-dropdown");
    // await page.locator("#bd-job-title .bd-select-trigger").click();
    await page.locator("#bd-job-title").click();
    await page.getByRole('option',{ name:'Software Architect'}).click();

    await page.pause()                        
    const options = page.locator("#bd-job-title-menu");
    console.log(await options.allTextContents());

// AutomSuggestion type and wait : You can select an option by its text content
    await page.getByPlaceholder("Search for Products").fill("Laptop");
    const automSuggestionResult = await page.locator("[data-testid='autosuggest-results']");
    console.log(await automSuggestionResult.allTextContents());
    const laptop = automSuggestionResult.getByText("Laptop", { exact: true });
    await expect(laptop).toBeVisible();
    const roleCount= await automSuggestionResult.getByRole("option").count();
    console.log("Total Role count is "+roleCount)
    await laptop.click();

// Searchable Custom Dropdown

   await page.getByPlaceholder("Type to search skills…").click();
        await page.getByPlaceholder("Type to search skills…").fill("Playwright");
    const customResult = page.locator("[data-testid='searchable-dropdown-menu']");

    console.log(await customResult.allTextContents());
    const playwrightSkill=await customResult.getByText("Playwright", { exact: true });
    await expect(playwrightSkill).toBeVisible();
    await playwrightSkill.click()                     
    });
});
