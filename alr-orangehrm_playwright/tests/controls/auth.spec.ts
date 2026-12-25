import { test , expect } from '@playwright/test';

test("TC_002_Validating https auth", async({ browser })=>{
	
	const context = await browser.newContext({

	
        httpCredentials:{

		username:"admin",
		password:"vinothqa"

	}

	});

	const page=await context.newPage();

	await page.goto("https://vinothqaacademy.com/basic-auth-demo/");
	await page.getByText("Test Basic Authentication").click()
    await page.waitForTimeout(2000)

})