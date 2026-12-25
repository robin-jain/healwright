import { test , expect } from '@playwright/test'

test("MultiPage", async({page, context })=>{
	
	await page.goto("https://vinothqaacademy.com/multiple-windows/");
    await page.waitForLoadState("load");
	 const promisePage= context.waitForEvent("page");

	await page.locator("[name='newbrowserwindow123']").click()
	const newPage=await promisePage;
	await newPage.waitForLoadState("load");
    console.log("This is new page "+await newPage.title())



})
