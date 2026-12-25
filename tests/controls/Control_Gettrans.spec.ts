import { test , expect } from '@playwright/test';

test("TC_001_To_GetTransactionDetailsfromPage", async({page})=>{
	
	await page.goto("https://vinothqaacademy.com/transaction-id/");
	await page.waitForLoadState("load");
	expect(await page.locator(".elementor-widget-container h2")).toBeVisible;

	expect(await page.locator(".elementor-widget-container #messageContainer")).toBeVisible;
	const transDetails= await page.locator(".elementor-widget-container #messageContainer").textContent();
	const transDetails1= (await page.locator(".elementor-widget-container #messageContainer").innerText()).trim();
	console.log("This is from 1st :"+transDetails)
	console.log("This is from 1st :"+transDetails1)
	console.log(transDetails1.match(/Transaction ID\s*:\s*(\d+)/));

})