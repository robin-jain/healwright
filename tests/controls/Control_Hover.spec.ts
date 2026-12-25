import { test , expect } from '@playwright/test'

test("TC_001", async({ page})=>{
	
await page.goto("https://vinothqaacademy.com/webtable/");
await page.waitForLoadState("load");

await page.locator("//*[@class='pull-right hidden-xs right_buttons']/following::a[text()='Demo Sites'] ").hover()

const c =page.locator(
  "//*[@class='pull-right hidden-xs right_buttons']/following::a[normalize-space()='Demo Sites']/following-sibling::ul//a[normalize-space()='Practice Automation']")
await page.locator(
  "//*[@class='pull-right hidden-xs right_buttons']/following::a[normalize-space()='Demo Sites']/following-sibling::ul//a[normalize-space()='Practice Automation']"
).hover();
// await page.locator("//*[@class='pull-right hidden-xs right_buttons']/following::a[text()='Demo Sites']/ul//a[text()='Practice Automation']").hover()

const registrationForm = c.locator(
    "xpath=following::a[text()='Registration Form']"
);
registrationForm.click()
// c.locator("//a[text()='Registration Form']").click()
await page.waitForTimeout(2000)


    

})